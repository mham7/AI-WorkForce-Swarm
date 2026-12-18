"""leads.research: local businesses from OpenStreetMap, scored out of 100, with email drafts.

payload: {"category": "dentist", "city": "Lahore", "limit": 20, "drafts": 3, "offer": "websites"}
Drafts use the LOCAL model and are never sent from here.
"""
import os
import re

from .. import brain, llm, security, web

SERVERS = ("https://overpass-api.de/api/interpreter",
           "https://overpass.private.coffee/api/interpreter",
           "https://overpass.kumi.systems/api/interpreter")
KEYS = ("amenity", "shop", "office", "craft", "healthcare", "leisure", "tourism")


def query_for(category, city):
    tag = re.sub(r"[^a-z_]", "", category.strip().lower().replace(" ", "_")).rstrip("s")
    place = re.sub(r'["\\\n]', "", city).strip()
    if not tag or not place:
        raise ValueError("category and city are required")
    parts = "".join(f'nwr["{k}"="{tag}"]["name"](area.a);' for k in KEYS)
    return (f'[out:json][timeout:60];area["name:en"="{place}"]["boundary"="administrative"]->.a;'
            f"({parts});out tags 200;")


def score(tags):
    """Higher = more likely to need web help AND possible to contact."""
    get = lambda *k: next((tags[x] for x in k if tags.get(x)), "")
    lead = {"name": tags.get("name", ""), "website": get("website", "contact:website"),
            "email": get("email", "contact:email"), "phone": get("phone", "contact:phone")}
    lead["score"] = (40 * (not lead["website"]) + 30 * bool(lead["email"])
                     + 20 * bool(lead["phone"]) + 10 * bool(tags.get("opening_hours")))
    return lead


def draft(lead, category, city, offer):
    facts = f"name: {lead['name']}\ncategory: {category}\ncity: {city}\nhas website: {bool(lead['website'])}"
    return llm.chat([
        {"role": "system", "content": brain.instructions("outreach") + "\nWrite a short, honest cold email under 90 words. Do not invent "
         "facts, numbers or past clients. Say they can reply 'no' to hear nothing more."},
        {"role": "user", "content": f"I offer: {offer}\n" + security.wrap_untrusted(facts, "openstreetmap")},
    ], model=llm.model_for("main"))


def search(ctx, query):
    """Free public servers are often busy, so try each in turn."""
    last = None
    for url in SERVERS:
        ctx.checkpoint("search", {"server": url})
        ctx.log("asking map server " + url.split("/")[2])
        try:
            data = web.get_json(url, {"data": query}, timeout=60)
            if data["elements"] or not data.get("remark"):
                return data["elements"]
            last = data["remark"]
        except (OSError, ValueError, KeyError) as e:
            last = e
    raise RuntimeError(f"all map servers failed: {last}")


def leads_research(ctx):
    p = ctx.task["payload"]
    category, city = p["category"], p["city"]
    elements = search(ctx, query_for(category, city))
    leads = sorted((score(e.get("tags", {})) for e in elements), key=lambda x: -x["score"])
    leads = leads[:int(p.get("limit", 20))]
    offer = p.get("offer") or brain.section("What I offer") or os.environ.get("WORKFORCE_OFFER", "websites and small business software")
    lines = [f"# Leads: {category} in {city}", "", "Data: OpenStreetMap contributors. Verify before contacting.", ""]
    lines += [f"- {x['score']}/100 {x['name']} | site: {x['website'] or 'none listed'} | "
              f"email: {x['email'] or '-'} | phone: {x['phone'] or '-'}" for x in leads] or ["No businesses found."]
    for x in leads[:int(p.get("drafts", 3))]:
        ctx.checkpoint("draft", {"name": x["name"]})
        ctx.log(f"drafting email for {x['name']}")
        try:
            lines += ["", f"## Draft for {x['name']} ({x['email'] or 'no email listed'})", "",
                      draft(x, category, city, offer)]
        except llm.LLMError as e:
            lines += ["", f"Drafting stopped: {e}"]
            break
    text = "\n".join(lines)
    return {"count": len(leads), "report": web.save_report(ctx.task["id"], text), "summary": text}

from .demo import demo_approval, demo_effect
from .jobs import jobs_search
from .leads import leads_research
from .outreach import outreach_send, remember, report_status
from .prompt import agent_prompt
from .software import software_build

HANDLERS = {
    "demo.effect": demo_effect,
    "demo.approval": demo_approval,
    "software.build": software_build,
    "jobs.search": jobs_search,
    "leads.research": leads_research,
    "outreach.send": outreach_send,
    "report.status": report_status,
    "agent.prompt": agent_prompt,
    "agent.remember": remember,
}

from .demo import demo_approval, demo_effect
from .software import software_build

HANDLERS = {
    "demo.effect": demo_effect,
    "demo.approval": demo_approval,
    "software.build": software_build,
    # Next: "email.command", "jobs.search", "leads.research" ...
}

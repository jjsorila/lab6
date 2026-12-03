# Lab 6 design decisions

| Decision | Reason | Alternative considered |
| --- | --- | --- |
| Use server-backed demo actor selection | One developer can demonstrate all four roles and newly activated accounts. Decisions still require an active actor of the correct role. | Separate password-based sign-in would introduce credential enrollment and recovery beyond this local lab. |
| Commit a delivery event with the business record | A service outage between save and webhook delivery can be recovered using the original ID. | An inline webhook after the insert can lose the request. |
| Use portal inbox notifications | Requesters can leave and later read the saved outcome. The spec makes email optional. | Email delivery adds a separate service to the acceptance environment. |
| Reuse the existing Docker n8n editor and workflow storage | The user already runs it on host port 5678. Configure callbacks to the host backend through host.docker.internal on Docker Desktop. | A second container would duplicate setup. [Docker networking](https://docs.docker.com/desktop/features/networking/networking-how-tos/) |

For human decisions use a webhook-triggered Wait node with header authentication. Its resume address is generated per execution. Start a separate execution for each stage and register its complete address with Inventory-BE. This gives each stage a distinct resume address. Confirm compatibility with the installed version during import. [n8n Wait documentation](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.wait/)

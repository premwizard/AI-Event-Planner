"""Tools that suggest a change. Each one only stores a proposal for the planner to decide on."""

import uuid
from typing import Annotated

from mcp.server import MCPServer
from pydantic import StringConstraints

from app.mcp_server.results import add_tool, as_text, shorten
from app.mcp_server.scope import ToolScope
from app.models.enums import ProposalKind
from app.schemas.assistant import MessageContent, TaskContent
from app.schemas.fields import Cleaned, Day, Name
from app.services.proposals import create_proposal

# As in MessageContent, so that the model is told what is wrong with its argument.
MessageText = Annotated[str, StringConstraints(min_length=1, max_length=4000), Cleaned]
# Enough to recognise it. The model wrote the rest itself.
MAX_REPEATED = 500


def add_write_tools(server: MCPServer, scope: ToolScope) -> None:
    async def suggest(kind: ProposalKind, content: TaskContent | MessageContent | uuid.UUID) -> str:
        async with scope.open() as (session, workspace):
            proposal = await create_proposal(
                session, workspace, scope.event_id, scope.run_id, kind, content
            )
            stored = proposal.content
        return as_text(
            {
                "note": "Suggested to the planner, who decides. Nothing has changed yet.",
                "suggestion": {
                    name: shorten(value, MAX_REPEATED) if isinstance(value, str) else value
                    for name, value in stored.items()
                },
            }
        )

    async def propose_task(title: Name, due_date: Day | None = None) -> str:
        """Suggests a new task for this event. This only suggests: the planner must approve it
        before it is added. Use it when the planner asks for a task or a reminder. Write
        due_date as YYYY-MM-DD, and leave it out when no date is known."""
        return await suggest(ProposalKind.ADD_TASK, TaskContent(title=title, due_date=due_date))

    async def propose_message(recipient: Name, body: MessageText) -> str:
        """Suggests the text of a message to a client or vendor. This only suggests: the planner
        must approve the draft, and it is never sent from here. Use it when the planner asks
        for a message, a reply or a reminder to somebody. A client never sees what vendors
        charge, the cost, the planner's markup or fee, so leave these out of a message to a
        client. The total of a saved client quote may be named."""
        content = MessageContent(recipient=recipient, body=body)
        return await suggest(ProposalKind.MESSAGE_DRAFT, content)

    async def propose_quote(quote_id: uuid.UUID) -> str:
        """Suggests choosing one confirmed vendor quote for this event. This only suggests: the
        planner must approve it before it counts. Take the quote_id from compare_quotes, and
        use it only when the planner wants to choose a vendor. paid_twice names services that
        another chosen vendor is already paid for: tell the planner about them."""
        return await suggest(ProposalKind.SELECT_QUOTE, quote_id)

    for tool in (propose_task, propose_message, propose_quote):
        add_tool(server, tool)

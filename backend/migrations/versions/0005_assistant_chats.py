"""Store AI Assistant conversations and their turns."""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "assistant_chats",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("title", sa.String(100), nullable=False),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("use_workspace", sa.Boolean(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
    )
    for key in ("user_id", "created_at", "updated_at"):
        op.create_index(f"ix_assistant_chats_{key}", "assistant_chats", [key])
    op.create_table(
        "assistant_chat_turns",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("chat_id", sa.String(36), sa.ForeignKey("assistant_chats.id", ondelete="CASCADE"), nullable=False),
        sa.Column("generation_id", sa.String(36), sa.ForeignKey("ai_generations.id", ondelete="CASCADE"),
                  nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("edited_reply", sa.Text(), nullable=True),
        sa.UniqueConstraint("chat_id", "position"),
    )
    op.create_index("ix_assistant_chat_turns_created_at", "assistant_chat_turns", ["created_at"])


def downgrade():
    op.drop_table("assistant_chat_turns")
    op.drop_table("assistant_chats")

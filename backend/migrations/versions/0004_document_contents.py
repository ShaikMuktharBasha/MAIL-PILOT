"""Add PostgreSQL-backed private document storage."""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "resume_file_contents",
        sa.Column("key", sa.String(160), sa.ForeignKey("resume_files.key", ondelete="CASCADE"), primary_key=True),
        sa.Column("content", sa.LargeBinary(), nullable=False),
    )


def downgrade():
    op.drop_table("resume_file_contents")

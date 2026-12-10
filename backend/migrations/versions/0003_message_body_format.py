"""Persist formatted composer bodies."""

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("email_messages", sa.Column("body_format", sa.String(16), nullable=False, server_default="plain"))


def downgrade():
    op.drop_column("email_messages", "body_format")

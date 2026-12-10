"""Store campaign metadata and recipient personalization state."""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("campaigns", sa.Column("details", sa.JSON(), nullable=False, server_default="{}"))
    op.add_column("campaign_recipients", sa.Column("personalization", sa.String(24), nullable=False, server_default="none"))
    op.add_column("campaign_recipients", sa.Column("personalization_started", sa.DateTime(), nullable=True))
    op.create_index("ix_campaign_recipients_personalization", "campaign_recipients", ["personalization"])


def downgrade():
    op.drop_index("ix_campaign_recipients_personalization", table_name="campaign_recipients")
    op.drop_column("campaign_recipients", "personalization_started")
    op.drop_column("campaign_recipients", "personalization")
    op.drop_column("campaigns", "details")

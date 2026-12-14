-- Informativa privacy letta dal cliente (spec allineamento §6.2). NULL = da mostrare al prossimo accesso.
ALTER TABLE customers ADD COLUMN privacy_read_at timestamptz;
GRANT UPDATE (privacy_read_at) ON customers TO palle_app;

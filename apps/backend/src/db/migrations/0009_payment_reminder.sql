-- Ultimo avviso di pagamento dell'admin, mostrato nell'area finché c'è un debito (spec allineamento §7.2).
ALTER TABLE customers ADD COLUMN payment_reminder_at timestamptz;
GRANT UPDATE (payment_reminder_at) ON customers TO palle_app;

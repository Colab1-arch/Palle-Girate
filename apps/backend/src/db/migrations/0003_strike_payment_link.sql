-- Collega uno strike azzerato al pagamento che lo ha azzerato (D18): così l'annullamento di quel pagamento
-- può ripristinare esattamente gli strike che aveva cancellato, e solo quelli (non i condoni dell'admin).
ALTER TABLE strikes ADD COLUMN cleared_by_payment_id uuid REFERENCES payments (id);
GRANT UPDATE (cleared_by_payment_id) ON strikes TO palle_app;

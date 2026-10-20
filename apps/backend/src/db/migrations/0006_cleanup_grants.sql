-- Pulizia periodica (job "cleanup") e anonimizzazione: il ruolo applicativo può cancellare sessioni vecchie
-- e righe vecchie dell'outbox, e azzerare lo user-agent delle sessioni di un cliente anonimizzato.
GRANT DELETE ON sessions TO palle_app;
GRANT DELETE ON notification_outbox TO palle_app;
GRANT UPDATE (user_agent) ON sessions TO palle_app;

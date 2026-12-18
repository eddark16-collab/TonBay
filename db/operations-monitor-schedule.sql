-- Production only, after verification of schema and admin alert delivery.
select cron.schedule('gembay-operations-monitor','*/5 * * * *','select public.gb_ops_scan();');

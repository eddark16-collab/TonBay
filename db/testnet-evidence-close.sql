-- Retire the one-off staging drill after verifying the recipient transaction.
do $$
begin
 if not exists (select from public.gb_testnet_evidence where step='receipt' and amount=100000000
    and hash='284291e8d5af00db5818159ecc53d89270fe0ea8dee1a26a918e5e2b1c2fdd52')
 then raise exception 'Receipt missing'; end if;
end $$;
revoke insert(step,ref,source,recipient,amount,hash) on public.gb_testnet_evidence from service_role;
notify pgrst,'reload schema';

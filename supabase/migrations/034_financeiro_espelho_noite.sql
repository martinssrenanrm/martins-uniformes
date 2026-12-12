-- 034: espelho do Conta Azul toda noite (11/12/2026). Precisa da 031 e da 033.
-- SÓ ACRESCENTA um horário no pg_cron; não apaga nem muda dado nenhum. Horário em UTC (Brasília = UTC-3):
--   financeiro-espelho-noite  03:20: depois da cópia da noite do Conta Azul (02:50), passa o que mudou para o Financeiro.
-- A função só grava o que mudou, não roda se o app for a fonte (fin_config.fonte = 'app') e para acima de 420 MB (fin_cabe()).
-- Desligar: select cron.unschedule('financeiro-espelho-noite');
-- Pode rodar de novo (recria o horário com o mesmo nome).
select cron.schedule('financeiro-espelho-noite', '20 6 * * *', 'select public.fin2_espelho_ca()');

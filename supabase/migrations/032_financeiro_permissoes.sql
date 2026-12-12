-- 032: permissões do financeiro próprio — aplicada em produção em 10/12/2026, com autorização.
-- Só tira permissão; não apaga nem muda dado. O Supabase dá EXECUTE a authenticated em toda função nova, e as auxiliares
-- (fin_ev, fin_rateio_grava, fin_rateio_ajusta...) são security definer sem conferir a gestão. Elas ficam só para as fin2_*,
-- que rodam como dono e conferem a gestão. A 031 atual já nasce assim; rodar esta de novo não muda nada.
revoke execute on function
  public.fin_hoje(), public.fin_eu(), public.fin_exige(), public.fin_ev(text, text, numeric, jsonb),
  public.fin_livre(text), public.fin_num(jsonb, text, numeric), public.fin_rateio_ajusta(uuid),
  public.fin_rateio_grava(uuid, jsonb, text, numeric), public.fin_parc_json(uuid),
  public.fin_saldo(uuid[], date), public.fin_cabe()
from authenticated;

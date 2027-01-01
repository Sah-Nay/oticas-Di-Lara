-- Atualizacao das tabelas usadas pelo painel profissional.
-- Ative TOTP no Supabase Auth e execute no SQL Editor. Preserva os registros.

begin;

alter table public.clientes
  add column if not exists data_nascimento date,
  add column if not exists grau text,
  add column if not exists fez_oculos boolean,
  add column if not exists valor_oculos numeric(10,2),
  add column if not exists observacoes text;

alter table public.consultas
  add column if not exists compareceu boolean;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'clientes_valor_oculos_nonnegative'
      and conrelid = 'public.clientes'::regclass
  ) then
    alter table public.clientes
      add constraint clientes_valor_oculos_nonnegative
      check (valor_oculos is null or valor_oculos >= 0);
  end if;
end;
$$;

alter table public.clientes enable row level security;
alter table public.consultas enable row level security;
alter table public.profissionais enable row level security;

drop policy if exists "profissionais ativos leem cadastro de profissionais" on public.profissionais;
create policy "profissionais ativos leem cadastro de profissionais"
on public.profissionais for select to authenticated
using (
  auth_user_id = (select auth.uid())
  and ativo = true
  and (select auth.jwt() ->> 'aal') = 'aal2'
);

drop policy if exists "profissionais ativos leem clientes" on public.clientes;
create policy "profissionais ativos leem clientes"
on public.clientes for select to authenticated
using (
  exists (
    select 1 from public.profissionais p
    where p.auth_user_id = (select auth.uid()) and p.ativo = true
  )
  and (select auth.jwt() ->> 'aal') = 'aal2'
);

drop policy if exists "profissionais ativos atualizam clientes" on public.clientes;
create policy "profissionais ativos atualizam clientes"
on public.clientes for update to authenticated
using (
  exists (
    select 1 from public.profissionais p
    where p.auth_user_id = (select auth.uid()) and p.ativo = true
  )
  and (select auth.jwt() ->> 'aal') = 'aal2'
)
with check (
  exists (
    select 1 from public.profissionais p
    where p.auth_user_id = (select auth.uid()) and p.ativo = true
  )
  and (select auth.jwt() ->> 'aal') = 'aal2'
);

drop policy if exists "profissionais ativos leem consultas" on public.consultas;
create policy "profissionais ativos leem consultas"
on public.consultas for select to authenticated
using (
  exists (
    select 1 from public.profissionais p
    where p.auth_user_id = (select auth.uid()) and p.ativo = true
  )
  and (select auth.jwt() ->> 'aal') = 'aal2'
);

drop policy if exists "profissionais ativos atualizam consultas" on public.consultas;
create policy "profissionais ativos atualizam consultas"
on public.consultas for update to authenticated
using (
  exists (
    select 1 from public.profissionais p
    where p.auth_user_id = (select auth.uid()) and p.ativo = true
  )
  and (select auth.jwt() ->> 'aal') = 'aal2'
)
with check (
  exists (
    select 1 from public.profissionais p
    where p.auth_user_id = (select auth.uid()) and p.ativo = true
  )
  and (select auth.jwt() ->> 'aal') = 'aal2'
);

revoke all on public.clientes, public.consultas, public.profissionais
  from public, anon, authenticated;

grant select on public.clientes to authenticated;
grant update (data_nascimento, grau, fez_oculos, valor_oculos, observacoes)
  on public.clientes to authenticated;
grant select on public.profissionais to authenticated;
grant select on public.consultas to authenticated;
grant update (status, compareceu) on public.consultas to authenticated;

create or replace function public.salvar_ficha_cliente(
  p_cliente_id bigint,
  p_data_nascimento date,
  p_grau text,
  p_fez_oculos boolean,
  p_valor_oculos numeric,
  p_observacoes text,
  p_comparecimentos jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_comparecimento jsonb;
  v_consulta_id bigint;
  v_compareceu boolean;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profissionais p
    where p.auth_user_id = auth.uid() and p.ativo = true
  ) or (select auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'Acesso nao autorizado.';
  end if;

  if p_data_nascimento > current_date then
    raise exception 'A data de aniversario nao pode estar no futuro.';
  end if;

  if p_valor_oculos is not null and p_valor_oculos < 0 then
    raise exception 'O valor dos oculos nao pode ser negativo.';
  end if;

  if jsonb_typeof(p_comparecimentos) is distinct from 'array' then
    raise exception 'A lista de comparecimentos e invalida.';
  end if;

  update public.clientes
  set data_nascimento = p_data_nascimento,
      grau = nullif(btrim(p_grau), ''),
      fez_oculos = p_fez_oculos,
      valor_oculos = p_valor_oculos,
      observacoes = nullif(btrim(p_observacoes), '')
  where id = p_cliente_id;

  if not found then
    raise exception 'Cliente nao encontrado.';
  end if;

  for v_comparecimento in
    select value from jsonb_array_elements(p_comparecimentos)
  loop
    v_consulta_id := nullif(v_comparecimento->>'id', '')::bigint;
    if v_consulta_id is null then
      raise exception 'Uma consulta informada nao e valida.';
    end if;

    v_compareceu := nullif(v_comparecimento->>'compareceu', '')::boolean;
    update public.consultas
    set compareceu = v_compareceu
    where id = v_consulta_id and cliente_id = p_cliente_id;

    if not found then
      raise exception 'Uma consulta nao pertence ao cliente informado.';
    end if;
  end loop;
end;
$$;

revoke all on function public.salvar_ficha_cliente(bigint,date,text,boolean,numeric,text,jsonb)
  from public, anon;
grant execute on function public.salvar_ficha_cliente(bigint,date,text,boolean,numeric,text,jsonb)
  to authenticated;

commit;

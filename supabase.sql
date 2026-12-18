-- ÓTICAS DI LARA — Supabase / PostgreSQL
-- Execute no SQL Editor do projeto Supabase.
-- Este script NÃO cria usuários no Auth nem define senhas.
-- No navegador use somente a chave publishable/anon. Nunca use service_role.

begin;

-- 1) Tabelas
create table if not exists public.clientes (
  id bigint generated always as identity primary key,
  codigo_cliente text unique,
  nome text not null,
  telefone text not null,
  email text,
  criado_em timestamptz not null default now()
);

create table if not exists public.consultas (
  id bigint generated always as identity primary key,
  cliente_id bigint not null references public.clientes(id),
  data_consulta date not null,
  horario time not null,
  servico text not null,
  status text not null default 'Agendada'
    check (status in ('Agendada', 'Confirmada', 'Concluída', 'Cancelada')),
  criado_em timestamptz not null default now()
);

create table if not exists public.profissionais (
  id bigint generated always as identity primary key,
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  id_profissional text not null unique,
  nome text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Índices usados pelo agendamento e pelo painel.
create unique index if not exists clientes_telefone_unique
  on public.clientes (telefone);

create unique index if not exists consultas_horario_ativo_unique
  on public.consultas (data_consulta, horario)
  where status <> 'Cancelada';

create index if not exists consultas_cliente_id_idx
  on public.consultas (cliente_id);

create index if not exists consultas_data_horario_idx
  on public.consultas (data_consulta, horario);

-- 2) RLS: tabelas não ficam públicas.
alter table public.clientes enable row level security;
alter table public.consultas enable row level security;
alter table public.profissionais enable row level security;

drop policy if exists "profissionais ativos leem cadastro de profissionais"
  on public.profissionais;
create policy "profissionais ativos leem cadastro de profissionais"
on public.profissionais
for select to authenticated
using (auth_user_id = (select auth.uid()) and ativo = true);

drop policy if exists "profissionais ativos leem clientes"
  on public.clientes;
create policy "profissionais ativos leem clientes"
on public.clientes
for select to authenticated
using (
  exists (
    select 1
    from public.profissionais p
    where p.auth_user_id = (select auth.uid())
      and p.ativo = true
  )
);

drop policy if exists "profissionais ativos leem consultas"
  on public.consultas;
create policy "profissionais ativos leem consultas"
on public.consultas
for select to authenticated
using (
  exists (
    select 1
    from public.profissionais p
    where p.auth_user_id = (select auth.uid())
      and p.ativo = true
  )
);

drop policy if exists "profissionais ativos atualizam consultas"
  on public.consultas;
create policy "profissionais ativos atualizam consultas"
on public.consultas
for update to authenticated
using (
  exists (
    select 1
    from public.profissionais p
    where p.auth_user_id = (select auth.uid())
      and p.ativo = true
  )
)
with check (
  exists (
    select 1
    from public.profissionais p
    where p.auth_user_id = (select auth.uid())
      and p.ativo = true
  )
);

-- Permissões SQL; RLS continua limitando quais linhas podem ser acessadas.
grant usage on schema public to anon, authenticated;
grant select on public.profissionais, public.clientes to authenticated;
grant select, update on public.consultas to authenticated;

-- 3) Agendamento público via RPC, sem liberar acesso direto às tabelas.
create or replace function public.agendar_consulta(
  p_nome text,
  p_telefone text,
  p_email text,
  p_data date,
  p_horario time,
  p_servico text
)
returns json
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cliente_id bigint;
  v_consulta_id bigint;
begin
  if nullif(trim(p_nome), '') is null
     or nullif(regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g'), '') is null
     or p_data is null
     or p_horario is null
     or nullif(trim(p_servico), '') is null then
    raise exception 'Preencha todos os campos obrigatórios.';
  end if;

  if p_data < current_date then
    raise exception 'A data informada já passou.';
  end if;

  if extract(dow from p_data) = 0 then
    raise exception 'Não há atendimento aos domingos.';
  end if;

  if p_horario not in (
    time '09:00', time '10:00', time '11:00',
    time '13:00', time '14:00', time '15:00',
    time '16:00', time '17:00', time '18:00'
  ) then
    raise exception 'Horário inválido.';
  end if;

  insert into public.clientes (nome, telefone, email)
  values (
    trim(p_nome),
    trim(p_telefone),
    nullif(trim(p_email), '')
  )
  on conflict (telefone) do update
    set nome = excluded.nome,
        email = coalesce(excluded.email, public.clientes.email)
  returning id into v_cliente_id;

  insert into public.consultas (
    cliente_id, data_consulta, horario, servico, status
  )
  values (
    v_cliente_id, p_data, p_horario, trim(p_servico), 'Agendada'
  )
  returning id into v_consulta_id;

  return json_build_object(
    'sucesso', true,
    'consulta_id', v_consulta_id
  );
exception
  when unique_violation then
    raise exception 'Este horário já foi reservado. Escolha outro horário.';
end;
$function$;

revoke all on function
  public.agendar_consulta(text, text, text, date, time, text)
  from public;
grant execute on function
  public.agendar_consulta(text, text, text, date, time, text)
  to anon, authenticated;

-- 4) Disponibiliza somente os horários ocupados, sem dados pessoais.
create or replace function public.horarios_ocupados(p_data date)
returns table (horario time)
language sql
security definer
set search_path = ''
as $function$
  select c.horario
  from public.consultas c
  where c.data_consulta = p_data
    and c.status <> 'Cancelada'
  order by c.horario;
$function$;

revoke all on function public.horarios_ocupados(date) from public;
grant execute on function public.horarios_ocupados(date)
  to anon, authenticated;

-- 5) Vincula contas já criadas em Authentication > Users.
-- O login no site transforma o ID digitado em:
-- Cassia -> cassia@login.otikadilara.com
-- Fun02  -> fun02@login.otikadilara.com
do $block$
declare
  v_cassia uuid;
  v_fun02 uuid;
begin
  select id into v_cassia
  from auth.users
  where lower(email) = 'cassia@login.otikadilara.com';

  select id into v_fun02
  from auth.users
  where lower(email) = 'fun02@login.otikadilara.com';

  if v_cassia is null or v_fun02 is null then
    raise exception
      'Não encontrei as duas contas. Em Authentication > Users, confirme cassia@login.otikadilara.com e fun02@login.otikadilara.com.';
  end if;

  -- Impede trocar silenciosamente o vínculo de uma conta que já pertença
  -- a outro profissional.
  if exists (
    select 1 from public.profissionais
    where auth_user_id = v_cassia
      and id_profissional <> 'Cassia'
  ) or exists (
    select 1 from public.profissionais
    where auth_user_id = v_fun02
      and id_profissional <> 'Fun02'
  ) then
    raise exception
      'Uma das contas já está vinculada a outro ID profissional. Revise public.profissionais antes de executar novamente.';
  end if;

  insert into public.profissionais (auth_user_id, id_profissional, nome, ativo)
  values
    (v_cassia, 'Cassia', 'Cassia', true),
    (v_fun02, 'Fun02', 'Fun02', true)
  on conflict (id_profissional) do update
    set auth_user_id = excluded.auth_user_id,
        nome = excluded.nome,
        ativo = true;
end;
$block$;

commit;

-- 6) Diagnóstico: deve retornar exatamente Cassia e Fun02, ambos ativos,
-- com os respectivos e-mails e auth_user_id.
select
  p.id_profissional,
  p.nome,
  p.ativo,
  p.auth_user_id,
  u.email,
  u.email_confirmed_at
from public.profissionais p
left join auth.users u on u.id = p.auth_user_id
where p.id_profissional in ('Cassia', 'Fun02')
order by p.id_profissional;

-- Se o resultado acima estiver correto, os dois profissionais estão
-- vinculados. Cada um ainda precisa entrar usando a própria senha do Auth.

 -- ÓTICAS DI LARA — esquema inicial para Supabase/PostgreSQL
-- Execute no SQL Editor de um projeto novo ou adapte com cuidado ao banco existente.
-- A chave service_role NUNCA deve ser colocada no navegador.

create table if not exists public.clientes (
  id bigint generated always as identity primary key,
  codigo_cliente text unique,
  nome text not null,
  telefone text not null,
  email text,
  data_nascimento date,
  grau text,
  fez_oculos boolean,
  valor_oculos numeric(10,2),
  observacoes text,
  criado_em timestamptz not null default now()
);

create unique index if not exists clientes_telefone_unique
  on public.clientes (telefone);

create table if not exists public.consultas (
  id bigint generated always as identity primary key,
  cliente_id bigint not null references public.clientes(id),
  data_consulta date not null,
  horario time not null,
  servico text not null,
  status text not null default 'Agendada'
    check (status in ('Agendada','Confirmada','Concluída','Cancelada')),
  compareceu boolean,
  criado_em timestamptz not null default now()
);

-- Reexecute este arquivo no SQL Editor para aplicar a ficha em projetos existentes.
alter table public.clientes add column if not exists data_nascimento date;
alter table public.clientes add column if not exists grau text;
alter table public.clientes add column if not exists fez_oculos boolean;
alter table public.clientes add column if not exists valor_oculos numeric(10,2);
alter table public.clientes add column if not exists observacoes text;
alter table public.consultas add column if not exists compareceu boolean;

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

-- Apenas um agendamento ativo por data/horário. Consultas canceladas liberam o horário.
create unique index if not exists consultas_horario_ativo_unique
  on public.consultas (data_consulta, horario)
  where status <> 'Cancelada';

create table if not exists public.profissionais (
  id bigint generated always as identity primary key,
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  id_profissional text not null unique,
  nome text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

alter table public.clientes enable row level security;
alter table public.consultas enable row level security;
alter table public.profissionais enable row level security;

-- Nenhuma política pública de leitura/escrita é criada.
-- Apenas profissionais ativos com sessao MFA (aal2) podem acessar os registros.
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

-- Privilégios SQL necessários; as políticas RLS continuam limitando as linhas.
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
    raise exception 'Acesso não autorizado.';
  end if;

  if p_data_nascimento > current_date then
    raise exception 'A data de aniversário não pode estar no futuro.';
  end if;

  if p_valor_oculos is not null and p_valor_oculos < 0 then
    raise exception 'O valor do óculos não pode ser negativo.';
  end if;

  if jsonb_typeof(p_comparecimentos) is distinct from 'array' then
    raise exception 'A lista de comparecimentos é inválida.';
  end if;

  update public.clientes
  set data_nascimento = p_data_nascimento,
      grau = nullif(btrim(p_grau), ''),
      fez_oculos = p_fez_oculos,
      valor_oculos = p_valor_oculos,
      observacoes = nullif(btrim(p_observacoes), '')
  where id = p_cliente_id;

  if not found then
    raise exception 'Cliente não encontrado.';
  end if;

  for v_comparecimento in
    select value from jsonb_array_elements(p_comparecimentos)
  loop
    v_consulta_id := nullif(v_comparecimento->>'id', '')::bigint;
    if v_consulta_id is null then
      raise exception 'Uma consulta informada não é válida.';
    end if;

    v_compareceu := nullif(v_comparecimento->>'compareceu', '')::boolean;
    update public.consultas
    set compareceu = v_compareceu
    where id = v_consulta_id and cliente_id = p_cliente_id;

    if not found then
      raise exception 'Uma consulta não pertence ao cliente informado.';
    end if;
  end loop;
end;
$$;

revoke all on function public.salvar_ficha_cliente(bigint,date,text,boolean,numeric,text,jsonb) from public, anon;
grant execute on function public.salvar_ficha_cliente(bigint,date,text,boolean,numeric,text,jsonb) to authenticated;

-- Função pública: recebe solicitação sem expor tabelas nem dados de outros clientes.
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
as $$
declare
  v_cliente_id bigint;
  v_consulta_id bigint;
begin
  if nullif(trim(p_nome), '') is null
     or nullif(regexp_replace(coalesce(p_telefone,''), '\D', '', 'g'), '') is null
     or p_data is null or p_horario is null
     or nullif(trim(p_servico), '') is null then
    raise exception 'Preencha todos os campos obrigatórios.';
  end if;

  if p_data < current_date then
    raise exception 'A data informada já passou.';
  end if;

  if extract(isodow from p_data) <> 3 then
    raise exception 'Os atendimentos estão disponíveis somente às quartas-feiras.';
  end if;

  if p_horario not in (
    time '17:00', time '17:20', time '17:40', time '18:00',
    time '18:20', time '18:40', time '19:00'
  ) then
    raise exception 'Horário inválido. Os horários são das 17:00 às 19:00, em intervalos de 20 minutos.';
  end if;

  insert into public.clientes (nome, telefone, email)
  values (trim(p_nome), trim(p_telefone), nullif(trim(p_email), ''))
  on conflict (telefone) do update
    set nome = excluded.nome,
        email = coalesce(excluded.email, public.clientes.email)
  returning id into v_cliente_id;

  insert into public.consultas (cliente_id, data_consulta, horario, servico, status)
  values (v_cliente_id, p_data, p_horario, trim(p_servico), 'Agendada')
  returning id into v_consulta_id;

  return json_build_object('sucesso', true, 'consulta_id', v_consulta_id);
exception
  when unique_violation then
    raise exception 'Este horário já foi reservado. Escolha outro horário.';
end;
$$;

revoke all on function public.agendar_consulta(text,text,text,date,time,text) from public;
grant execute on function public.agendar_consulta(text,text,text,date,time,text) to anon, authenticated;

-- Retorna somente horários ocupados, sem nomes, telefones ou outros dados pessoais.
create or replace function public.horarios_ocupados(p_data date)
returns table (horario time)
language sql
security definer
set search_path = ''
as $$
  select c.horario
  from public.consultas c
  where c.data_consulta = p_data and c.status <> 'Cancelada'
  order by c.horario;
$$;

revoke all on function public.horarios_ocupados(date) from public;
grant execute on function public.horarios_ocupados(date) to anon, authenticated;

-- NOTAS DE CONFIGURAÇÃO:
-- 1. Em Authentication > Users, crie/ confira estas contas e suas senhas:
--    cassia@login.otikadilara.com (ID profissional: Cassia)
--    fun02@login.otikadilara.com  (ID profissional: Fun02)
--    As senhas são definidas no Supabase Auth, nunca neste arquivo.
-- 2. Execute este bloco depois de confirmar que as duas contas existem:
do $$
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
    raise exception 'Confira em Authentication > Users os e-mails cassia@login.otikadilara.com e fun02@login.otikadilara.com.';
  end if;

  if exists (
    select 1 from public.profissionais
    where auth_user_id = v_cassia and id_profissional <> 'Cassia'
  ) or exists (
    select 1 from public.profissionais
    where auth_user_id = v_fun02 and id_profissional <> 'Fun02'
  ) then
    raise exception 'Uma dessas contas Auth já está vinculada a outro ID profissional; revise o cadastro antes de continuar.';
  end if;

  insert into public.profissionais (auth_user_id, id_profissional, nome)
  values
    (v_cassia, 'Cassia', 'Cassia'),
    (v_fun02, 'Fun02', 'Fun02')
  on conflict (id_profissional) do update
    set auth_user_id = excluded.auth_user_id,
        nome = excluded.nome,
        ativo = true;
end;
$$;

-- Confira se os dois acessos estão vinculados e ativos:
select p.id_profissional, p.nome, p.ativo, u.email
from public.profissionais p
join auth.users u on u.id = p.auth_user_id
where p.id_profissional in ('Cassia', 'Fun02')
order by p.id_profissional;

-- Para desativar um acesso:
-- update public.profissionais set ativo = false where id_profissional = 'Cassia';
-- update public.profissionais set ativo = false where id_profissional = 'Fun02';

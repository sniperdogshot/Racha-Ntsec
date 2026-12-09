-- Rode este script uma vez no Supabase: SQL Editor → New query → colar → Run.
-- Cria a tabela onde o app guarda tudo: cada jogador, racha salvo e a lista do jogo é uma linha.

create table if not exists public.racha_items (
  group_id   text        not null,              -- id do racha (ex.: ntsec); '_rachas' guarda a lista de rachas
  kind       text        not null,              -- player | match | meta | group
  item_id    text        not null,
  data       jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (group_id, kind, item_id)
);

-- Quem tem o link do site pode ver e editar (a chave usada no site é pública).
grant select, insert, update, delete on public.racha_items to anon, authenticated;
alter table public.racha_items enable row level security;

drop policy if exists "racha ler"     on public.racha_items;
drop policy if exists "racha inserir" on public.racha_items;
drop policy if exists "racha alterar" on public.racha_items;
drop policy if exists "racha apagar"  on public.racha_items;

create policy "racha ler"     on public.racha_items for select to anon, authenticated using (true);
create policy "racha inserir" on public.racha_items for insert to anon, authenticated with check (true);
create policy "racha alterar" on public.racha_items for update to anon, authenticated using (true) with check (true);
create policy "racha apagar"  on public.racha_items for delete to anon, authenticated using (true);

-- Avisos em tempo real: quando alguém muda algo, os outros veem na hora.
do $$
begin
  alter publication supabase_realtime add table public.racha_items;
exception when duplicate_object then null;
end $$;

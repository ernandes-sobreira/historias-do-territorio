-- PROPOSTA NÃO APLICADA. Use somente em um projeto dedicado, após revisão.
-- O navegador tem somente leitura de histórias/fotos autorizadas e escrita de interações.
-- Criação de comunidades, convites e publicação de mídias passam por serviço privado futuro.
begin;
create table public.ht_communities (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(name) between 1 and 120),
 categories jsonb not null default '["Roça","Água","Caminho","Plantas","Memória","Outros"]'::jsonb
);
create table public.ht_members (
 community_id uuid not null references public.ht_communities(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check(role in ('admin','moderator','member')),
 primary key(community_id,user_id)
);
create index ht_members_user on public.ht_members(user_id);
create table public.ht_stories (
 community_id uuid not null references public.ht_communities(id) on delete cascade,
 id uuid not null,
 author_id uuid not null references auth.users(id),
 title text not null check(length(title) between 1 and 120),
 description text not null default '' check(length(description)<=5000),
 category text not null check(length(category) between 1 and 60),
 privacy text not null check(privacy in ('hidden','approx','exact')),
 shared_geometry jsonb,
 accuracy_m numeric check(accuracy_m is null or accuracy_m>=0),
 created_at timestamptz not null default now(),
 primary key(community_id,id),
 check ((privacy='hidden' and shared_geometry is null and accuracy_m is null)
 or (privacy='approx' and accuracy_m is null and shared_geometry is not null and shared_geometry->>'type'='Polygon')
 or (privacy='exact' and shared_geometry is not null and shared_geometry->>'type' in ('Point','Polygon')))
);
-- Não existe campo para armazenar localização original de uma publicação aproximada/oculta.
create table public.ht_photos (
 community_id uuid not null,
 story_id uuid not null,
 id uuid not null,
 object_path text not null unique,
 primary key(community_id,story_id,id),
 foreign key(community_id,story_id) references public.ht_stories(community_id,id) on delete cascade,
 check(object_path=community_id::text||'/'||story_id::text||'/'||id::text||'.jpg')
);
create table public.ht_comments (
 id uuid primary key default gen_random_uuid(),
 community_id uuid not null,
 story_id uuid not null,
 author_id uuid not null default auth.uid() references auth.users(id),
 body text not null check(length(btrim(body)) between 1 and 1000),
 created_at timestamptz not null default now(),
 foreign key(community_id,story_id) references public.ht_stories(community_id,id) on delete cascade
);
create table public.ht_likes (
 community_id uuid not null,
 story_id uuid not null,
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 primary key(community_id,story_id,user_id),
 foreign key(community_id,story_id) references public.ht_stories(community_id,id) on delete cascade
);
create schema if not exists ht_private;
revoke all on schema ht_private from public,anon,authenticated;
create table ht_private.invites (
 token_hash text primary key,
 community_id uuid not null references public.ht_communities(id) on delete cascade,
 expires_at timestamptz not null,
 consumed_at timestamptz,
 created_by uuid not null references auth.users(id)
);
alter table ht_private.invites enable row level security;
alter table public.ht_communities enable row level security;
alter table public.ht_members enable row level security;
alter table public.ht_stories enable row level security;
alter table public.ht_photos enable row level security;
alter table public.ht_comments enable row level security;
alter table public.ht_likes enable row level security;
revoke all on public.ht_communities,public.ht_members,public.ht_stories,public.ht_photos,public.ht_comments,public.ht_likes from public,anon,authenticated;
grant select on public.ht_communities,public.ht_members,public.ht_stories,public.ht_photos,public.ht_comments,public.ht_likes to authenticated;
grant insert(community_id,story_id,body),delete on public.ht_comments to authenticated;
grant insert(community_id,story_id),delete on public.ht_likes to authenticated;
create policy ht_read_own_membership on public.ht_members for select to authenticated using (user_id=(select auth.uid()));
create policy ht_read_community on public.ht_communities for select to authenticated using (exists(select 1 from public.ht_members m where m.community_id=ht_communities.id and m.user_id=(select auth.uid())));
create policy ht_read_story on public.ht_stories for select to authenticated using (exists(select 1 from public.ht_members m where m.community_id=ht_stories.community_id and m.user_id=(select auth.uid())));
create policy ht_read_photo on public.ht_photos for select to authenticated using (exists(select 1 from public.ht_members m where m.community_id=ht_photos.community_id and m.user_id=(select auth.uid())));
create policy ht_read_comments on public.ht_comments for select to authenticated using (exists(select 1 from public.ht_members m where m.community_id=ht_comments.community_id and m.user_id=(select auth.uid())));
create policy ht_add_comment on public.ht_comments for insert to authenticated with check (author_id=(select auth.uid()) and exists(select 1 from public.ht_members m where m.community_id=ht_comments.community_id and m.user_id=(select auth.uid())));
create policy ht_remove_comment on public.ht_comments for delete to authenticated using (exists(select 1 from public.ht_members m where m.community_id=ht_comments.community_id and m.user_id=(select auth.uid()) and (ht_comments.author_id=(select auth.uid()) or m.role in ('admin','moderator'))));
create policy ht_read_likes on public.ht_likes for select to authenticated using (exists(select 1 from public.ht_members m where m.community_id=ht_likes.community_id and m.user_id=(select auth.uid())));
create policy ht_add_like on public.ht_likes for insert to authenticated with check (user_id=(select auth.uid()) and exists(select 1 from public.ht_members m where m.community_id=ht_likes.community_id and m.user_id=(select auth.uid())));
create policy ht_remove_like on public.ht_likes for delete to authenticated using (user_id=(select auth.uid()) and exists(select 1 from public.ht_members m where m.community_id=ht_likes.community_id and m.user_id=(select auth.uid())));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('ht-private-photos','ht-private-photos',false,5242880,array['image/jpeg']);
create policy ht_read_private_objects on storage.objects for select to authenticated using (bucket_id='ht-private-photos' and exists(select 1 from public.ht_photos p join public.ht_members m on m.community_id=p.community_id where p.object_path=storage.objects.name and m.user_id=(select auth.uid())));
-- Nenhuma política de INSERT/UPDATE para clientes no Storage. Publicação somente via servidor que recodifica a imagem.
commit;

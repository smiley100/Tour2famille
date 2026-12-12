-- =====================================================================
-- Tour de famille : schéma de la base (Supabase / PostgreSQL)
-- À exécuter une fois dans Supabase > SQL Editor (ou `supabase db push`).
--
-- Principes :
--  * aucune suppression : pas de droit DELETE, on archive (active = false, annulee = true…) ;
--  * droits vérifiés côté serveur (Row Level Security) selon le poste validé ;
--  * chaque écriture est inscrite dans le journal (qui, quoi, quand, avant, après).
-- =====================================================================

set client_min_messages = warning;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table if not exists public.membres (
  id           uuid primary key default gen_random_uuid(),
  nom          text not null check (length(trim(nom)) > 0),
  telephone    text,
  couleur      text not null default '#F9C6D3',
  active       boolean not null default true,
  date_entree  date not null default current_date,
  date_sortie  date,
  created_at   timestamptz not null default now()
);

create table if not exists public.comptes (
  id             uuid primary key references auth.users (id),
  membre_id      uuid references public.membres (id),
  nom            text not null,
  telephone      text,
  email          text,
  poste_demande  text check (poste_demande in ('presidence','secretariat','tresorerie','ambiance','communication')),
  poste          text check (poste in ('presidence','secretariat','tresorerie','ambiance','communication')),
  poste_valide   boolean not null default false,
  est_admin      boolean not null default false,
  created_at     timestamptz not null default now()
);
create unique index if not exists comptes_membre_unique on public.comptes (membre_id) where membre_id is not null;

create table if not exists public.tours (
  id                          uuid primary key default gen_random_uuid(),
  numero                      integer not null,
  date                        date not null,
  heure_debut                 time not null default '13:00',
  lieu                        text,
  hote_1                      uuid references public.membres (id),
  hote_2                      uuid references public.membres (id),
  statut                      text not null default 'a_venir' check (statut in ('a_venir','en_cours','termine','annule')),
  programme_ambiance          text,
  compte_rendu                text,
  montant_cotisation_applique integer,
  motif_annulation            text,
  created_at                  timestamptz not null default now()
);

create table if not exists public.presences (
  tour_id        uuid not null references public.tours (id),
  membre_id      uuid not null references public.membres (id),
  statut         text check (statut in ('presente','absente')),
  heure_arrivee  time,
  updated_at     timestamptz not null default now(),
  primary key (tour_id, membre_id)
);

create table if not exists public.cotisations (
  tour_id        uuid not null references public.tours (id),
  membre_id      uuid not null references public.membres (id),
  montant        integer,
  payee          boolean not null default false,
  date_paiement  timestamptz,
  saisie_par     uuid default auth.uid(),
  primary key (tour_id, membre_id)
);

create table if not exists public.amendes (
  id                uuid primary key default gen_random_uuid(),
  membre_id         uuid not null references public.membres (id),
  tour_id           uuid references public.tours (id),
  type              text not null check (type in ('retard','absences','autre')),
  montant           integer,
  motif             text not null default '',
  payee             boolean not null default false,
  date_paiement     timestamptz,
  annulee           boolean not null default false,
  motif_annulation  text,
  saisie_par        uuid default auth.uid(),
  created_at        timestamptz not null default now()
);

create table if not exists public.demandes (
  id             uuid primary key default gen_random_uuid(),
  membre_id      uuid not null references public.membres (id),
  type           text not null default 'permission' check (type in ('permission','autre')),
  tours          uuid[] not null default '{}',
  motif          text not null default '',
  statut         text not null default 'en_attente' check (statut in ('en_attente','acceptee','refusee')),
  decidee_par    uuid,
  date_decision  timestamptz,
  commentaire    text,
  created_at     timestamptz not null default now()
);

create table if not exists public.annonces (
  id          uuid primary key default gen_random_uuid(),
  texte       text not null,
  auteur      text,
  archivee    boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists public.reglages (
  id                integer primary key default 1 check (id = 1),
  heure_debut       time not null default '13:00',
  heure_limite      time not null default '13:30',
  amende_retard_1   integer not null default 250,
  amende_retard_2   integer not null default 500,
  montant_cotisation integer,
  amende_absences   integer
);
insert into public.reglages (id) values (1) on conflict (id) do nothing;

create table if not exists public.journal (
  id          bigserial primary key,
  auteur_id   uuid,
  auteur_nom  text,
  action      text not null,
  table_nom   text not null,
  ligne_id    text,
  ancienne    jsonb,
  nouvelle    jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists journal_date on public.journal (created_at desc);

-- ---------------------------------------------------------------------
-- Fonctions de droits
-- ---------------------------------------------------------------------

create or replace function public.est_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from comptes c where c.id = auth.uid() and c.est_admin);
$$;

create or replace function public.a_le_poste(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from comptes c
    where c.id = auth.uid() and (c.est_admin or (c.poste = p and c.poste_valide))
  );
$$;

-- ---------------------------------------------------------------------
-- Journal des modifications (toutes les tables)
-- ---------------------------------------------------------------------

create or replace function public.journaliser() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_nom text;
  v_id  text;
  v_new jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = v_new then
    return new;
  end if;
  select coalesce(m.nom, c.nom) into v_nom
    from comptes c left join membres m on m.id = c.membre_id
   where c.id = auth.uid();
  v_id := coalesce(v_new ->> 'id', (v_new ->> 'tour_id') || '/' || (v_new ->> 'membre_id'));
  insert into journal (auteur_id, auteur_nom, action, table_nom, ligne_id, ancienne, nouvelle)
  values (auth.uid(), coalesce(v_nom, 'Système'), lower(tg_op), tg_table_name, v_id,
          case when tg_op = 'UPDATE' then to_jsonb(old) end, v_new);
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['membres','comptes','tours','presences','cotisations','amendes','demandes','annonces','reglages'] loop
    execute format('drop trigger if exists journal_%1$s on public.%1$s', t);
    execute format('create trigger journal_%1$s after insert or update on public.%1$s for each row execute function public.journaliser()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Garde-fous
-- ---------------------------------------------------------------------

-- Comptes : seule l'administratrice attribue les postes. Le tout premier compte créé devient administratrice.
create or replace function public.garde_comptes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.poste := null;
    new.poste_valide := false;
    new.est_admin := not exists (select 1 from comptes where est_admin);
    return new;
  end if;
  if not est_admin() then
    new.poste := old.poste;
    new.poste_valide := old.poste_valide;
    new.est_admin := old.est_admin;
    new.id := old.id;
  end if;
  return new;
end $$;
drop trigger if exists garde_comptes on public.comptes;
create trigger garde_comptes before insert or update on public.comptes
  for each row execute function public.garde_comptes();

-- Tours : chaque poste ne modifie que sa partie.
create or replace function public.garde_tours() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if est_admin() or coalesce(current_setting('tdf.systeme', true), '') = 'on' then
    return new;
  end if;
  if (new.numero, new.date, new.heure_debut, new.lieu, new.hote_1, new.hote_2, new.statut,
      new.motif_annulation, new.montant_cotisation_applique)
     is distinct from
     (old.numero, old.date, old.heure_debut, old.lieu, old.hote_1, old.hote_2, old.statut,
      old.motif_annulation, old.montant_cotisation_applique)
     and not a_le_poste('presidence') then
    raise exception 'Seule la présidence peut modifier la date, le lieu, le binôme ou le statut du tour' using errcode = '42501';
  end if;
  if new.programme_ambiance is distinct from old.programme_ambiance and not a_le_poste('ambiance') then
    raise exception 'Seule l''équipe d''ambiance peut modifier le programme' using errcode = '42501';
  end if;
  if new.compte_rendu is distinct from old.compte_rendu and not a_le_poste('secretariat') then
    raise exception 'Seul le secrétariat peut modifier le compte rendu' using errcode = '42501';
  end if;
  new.id := old.id;
  new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists garde_tours on public.tours;
create trigger garde_tours before update on public.tours
  for each row execute function public.garde_tours();

-- Demandes : la date de décision et la personne qui décide sont notées automatiquement.
create or replace function public.garde_demandes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.statut is distinct from old.statut then
    new.decidee_par := auth.uid();
    new.date_decision := now();
  else
    new.decidee_par := old.decidee_par;
    new.date_decision := old.date_decision;
  end if;
  new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists garde_demandes on public.demandes;
create trigger garde_demandes before update on public.demandes
  for each row execute function public.garde_demandes();

create or replace function public.maj_presence() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists maj_presence on public.presences;
create trigger maj_presence before insert or update on public.presences
  for each row execute function public.maj_presence();

-- ---------------------------------------------------------------------
-- Amende de retard calculée automatiquement (règle 4.1)
-- ---------------------------------------------------------------------

create or replace function public.calc_amende_retard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t        tours;
  r        reglages;
  debut    time;
  limite   time;
  arrivee  time;
  v_mont   integer := 0;
  ex       amendes;
  v_motif  text;
begin
  select * into t from tours where id = new.tour_id;
  select * into r from reglages where id = 1;
  if new.statut = 'presente' and new.heure_arrivee is not null
     and new.membre_id is distinct from t.hote_1 and new.membre_id is distinct from t.hote_2 then
    debut  := coalesce(t.heure_debut, r.heure_debut);
    limite := debut + (r.heure_limite - r.heure_debut);
    arrivee := date_trunc('minute', new.heure_arrivee::interval)::time;
    if arrivee > limite then v_mont := r.amende_retard_2;
    elsif arrivee > debut then v_mont := r.amende_retard_1;
    end if;
    v_motif := 'Retard : arrivée à ' || extract(hour from arrivee)::int || 'h' || to_char(arrivee, 'MI');
  end if;

  select * into ex from amendes
   where tour_id = new.tour_id and membre_id = new.membre_id and type = 'retard' and not annulee
   limit 1;

  if found and ex.payee then
    return new; -- déjà réglée : on n'y touche plus
  end if;

  if v_mont = 0 then
    if found then
      update amendes set annulee = true, motif_annulation = 'Heure d''arrivée corrigée' where id = ex.id;
    end if;
  elsif found then
    if ex.montant is distinct from v_mont or ex.motif is distinct from v_motif then
      update amendes set montant = v_mont, motif = v_motif where id = ex.id;
    end if;
  else
    insert into amendes (membre_id, tour_id, type, montant, motif, saisie_par)
    values (new.membre_id, new.tour_id, 'retard', v_mont, v_motif, auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists calc_amende_retard on public.presences;
create trigger calc_amende_retard after insert or update on public.presences
  for each row execute function public.calc_amende_retard();

-- ---------------------------------------------------------------------
-- Séance : commencer / terminer
-- ---------------------------------------------------------------------

create or replace function public.commencer_seance(p_tour uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tours;
begin
  if not (a_le_poste('presidence') or a_le_poste('secretariat') or a_le_poste('tresorerie')) then
    raise exception 'Non autorisée' using errcode = '42501';
  end if;
  select * into t from tours where id = p_tour for update;
  if not found or t.statut in ('termine','annule') then
    return;
  end if;
  perform set_config('tdf.systeme', 'on', true);
  if t.statut = 'a_venir' then
    update tours set statut = 'en_cours' where id = p_tour;
  end if;
  insert into presences (tour_id, membre_id, statut, heure_arrivee)
  select p_tour, h, 'presente', t.heure_debut
    from unnest(array[t.hote_1, t.hote_2]) as h
   where h is not null
  on conflict (tour_id, membre_id) do nothing;
  perform set_config('tdf.systeme', 'off', true);
end $$;

create or replace function public.terminer_tour(p_tour uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tours; r reglages;
begin
  if not (a_le_poste('presidence') or a_le_poste('secretariat') or a_le_poste('tresorerie')) then
    raise exception 'Non autorisée' using errcode = '42501';
  end if;
  select * into t from tours where id = p_tour for update;
  if not found or t.statut in ('termine','annule') then
    return;
  end if;
  select * into r from reglages where id = 1;
  perform set_config('tdf.systeme', 'on', true);

  -- Les hôtes sont présentes ; les personnes non cochées sont notées absentes.
  insert into presences (tour_id, membre_id, statut, heure_arrivee)
  select p_tour, m.id,
         case when m.id in (t.hote_1, t.hote_2) then 'presente' else 'absente' end,
         case when m.id in (t.hote_1, t.hote_2) then t.heure_debut end
    from membres m
   where (m.date_entree <= t.date and (m.date_sortie is null or m.date_sortie > t.date)
          and (m.active or m.date_sortie is not null))
      or m.id in (t.hote_1, t.hote_2)
  on conflict (tour_id, membre_id) do update
     set statut = excluded.statut, heure_arrivee = excluded.heure_arrivee
   where presences.statut is null;

  update tours
     set statut = 'termine',
         montant_cotisation_applique = coalesce(t.montant_cotisation_applique, r.montant_cotisation)
   where id = p_tour;
  perform set_config('tdf.systeme', 'off', true);
end $$;

revoke all on function public.commencer_seance(uuid) from public, anon;
revoke all on function public.terminer_tour(uuid) from public, anon;
grant execute on function public.commencer_seance(uuid) to authenticated;
grant execute on function public.terminer_tour(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------

alter table public.membres     enable row level security;
alter table public.comptes     enable row level security;
alter table public.tours       enable row level security;
alter table public.presences   enable row level security;
alter table public.cotisations enable row level security;
alter table public.amendes     enable row level security;
alter table public.demandes    enable row level security;
alter table public.annonces    enable row level security;
alter table public.reglages    enable row level security;
alter table public.journal     enable row level security;

-- Lecture : toutes les personnes connectées (jamais le public).
do $$
declare t text;
begin
  foreach t in array array['membres','comptes','tours','presences','cotisations','amendes','demandes','annonces','reglages','journal'] loop
    execute format('drop policy if exists lecture on public.%I', t);
    execute format('create policy lecture on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

-- Écriture selon la matrice des droits.
create or replace function public.politique_ecriture(p_table text, p_condition text) returns void
language plpgsql as $$
begin
  execute format('drop policy if exists ajout on public.%I', p_table);
  execute format('drop policy if exists modification on public.%I', p_table);
  execute format('create policy ajout on public.%I for insert to authenticated with check (%s)', p_table, p_condition);
  execute format('create policy modification on public.%I for update to authenticated using (%s) with check (%s)', p_table, p_condition, p_condition);
end $$;

select public.politique_ecriture('membres',     $c$a_le_poste('secretariat')$c$);
select public.politique_ecriture('presences',   $c$a_le_poste('secretariat')$c$);
select public.politique_ecriture('cotisations', $c$a_le_poste('tresorerie')$c$);
select public.politique_ecriture('amendes',     $c$a_le_poste('tresorerie')$c$);
select public.politique_ecriture('demandes',    $c$a_le_poste('tresorerie')$c$);
select public.politique_ecriture('reglages',    $c$a_le_poste('tresorerie')$c$);
select public.politique_ecriture('annonces',    $c$a_le_poste('communication')$c$);

drop policy if exists ajout on public.tours;
drop policy if exists modification on public.tours;
create policy ajout on public.tours for insert to authenticated with check (a_le_poste('presidence'));
create policy modification on public.tours for update to authenticated
  using (a_le_poste('presidence') or a_le_poste('ambiance') or a_le_poste('secretariat'))
  with check (a_le_poste('presidence') or a_le_poste('ambiance') or a_le_poste('secretariat'));

drop policy if exists ajout on public.comptes;
drop policy if exists modification on public.comptes;
create policy ajout on public.comptes for insert to authenticated with check (id = auth.uid());
create policy modification on public.comptes for update to authenticated
  using (id = auth.uid() or est_admin()) with check (id = auth.uid() or est_admin());

drop function public.politique_ecriture(text, text);

-- Aucune suppression, pour personne (on archive à la place). Le journal n'est écrit que par les déclencheurs.
revoke delete, truncate on all tables in schema public from anon, authenticated;
revoke insert, update on public.journal from anon, authenticated;
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------
-- Temps réel
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['membres','comptes','tours','presences','cotisations','amendes','demandes','annonces','reglages'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

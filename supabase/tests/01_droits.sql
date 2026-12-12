-- Scénario de vérification des droits (RLS) et des déclencheurs. Les lignes « doit échouer » doivent afficher une ERREUR.
\set ON_ERROR_STOP 0
\pset footer off
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),('00000000-0000-0000-0000-00000000000d');
set role authenticated;
-- 1. Premier compte = administratrice ; un compte ne peut pas s'attribuer un poste
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into comptes (id, nom, poste, poste_valide) values (auth.uid(), 'Admin', 'tresorerie', true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into comptes (id, nom, poste_demande, est_admin) values (auth.uid(), 'Sec', 'secretariat', true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into comptes (id, nom, poste_demande) values (auth.uid(), 'Tres', 'tresorerie');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into comptes (id, nom) values (auth.uid(), 'Membre');
update comptes set poste='presidence', poste_valide=true where id = auth.uid();
select nom, poste, poste_valide, est_admin from comptes order by nom;
\echo '--- membre simple : ajout membre doit échouer'
insert into membres (nom) values ('Pirate');
\echo '--- admin valide les postes'
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update comptes set poste = poste_demande, poste_valide = true where poste_demande is not null;
insert into membres (id, nom) values ('11111111-1111-1111-1111-111111111111','Awa'),('22222222-2222-2222-2222-222222222222','Fatou'),('33333333-3333-3333-3333-333333333333','Khady'),('44444444-4444-4444-4444-444444444444','Rama');
insert into tours (id, numero, date, hote_1, hote_2) values ('99999999-9999-9999-9999-999999999999', 1, '2027-01-10','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222');
update reglages set montant_cotisation = 2500;
\echo '--- secrétariat : commence la séance, coche Khady à 13h20'
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select commencer_seance('99999999-9999-9999-9999-999999999999');
insert into presences (tour_id, membre_id, statut, heure_arrivee) values ('99999999-9999-9999-9999-999999999999','33333333-3333-3333-3333-333333333333','presente','13:20');
select m.nom, a.montant, a.motif, a.annulee from amendes a join membres m on m.id=a.membre_id;
\echo '--- correction : 13h45 puis 12h55'
update presences set heure_arrivee='13:45' where membre_id='33333333-3333-3333-3333-333333333333';
select montant, motif, annulee from amendes;
update presences set heure_arrivee='12:55' where membre_id='33333333-3333-3333-3333-333333333333';
select montant, motif, annulee from amendes;
\echo '--- secrétariat : cotisation doit échouer, date du tour doit échouer, compte rendu OK'
insert into cotisations (tour_id, membre_id, payee) values ('99999999-9999-9999-9999-999999999999','33333333-3333-3333-3333-333333333333', true);
update tours set date='2027-02-01';
update tours set compte_rendu = 'Super journée';
\echo '--- trésorerie : cotisation OK, présence doit échouer, suppression doit échouer'
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into cotisations (tour_id, membre_id, montant, payee) values ('99999999-9999-9999-9999-999999999999','33333333-3333-3333-3333-333333333333', 2500, true);
update presences set statut='absente' where membre_id='33333333-3333-3333-3333-333333333333';
select count(*) as presences_modifiees_par_tresorerie from presences where statut='absente';
delete from amendes;
\echo '--- trésorerie termine le tour : Rama notée absente, montant figé'
select terminer_tour('99999999-9999-9999-9999-999999999999');
select t.statut, t.montant_cotisation_applique, t.compte_rendu from tours t;
select m.nom, p.statut, p.heure_arrivee from presences p join membres m on m.id=p.membre_id order by m.nom;
\echo '--- demande : décision horodatée'
insert into demandes (id, membre_id, tours, motif) values ('55555555-5555-5555-5555-555555555555','44444444-4444-4444-4444-444444444444', array['99999999-9999-9999-9999-999999999999'::uuid], 'Voyage');
update demandes set statut='acceptee';
select statut, decidee_par is not null as decidee, date_decision is not null as datee from demandes;
\echo '--- journal (lecture seule)'
insert into journal (action, table_nom) values ('x','y');
select auteur_nom, action, table_nom from journal order by id;
reset role;
set role anon;
\echo '--- anon ne voit rien'
select count(*) from membres;

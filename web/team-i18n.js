// The Team page in French and Dutch (UX test 28 Dec: it stayed in English after switching language).
// The page is drawn in English by team.js, team-roles.js, team-suppliers.js, team-rfq.js and React; this swaps the words on
// screen for the chosen language, and back. Only whole phrases listed here change, so names, notes and tender titles never do.
(function (root) {
  "use strict";
  // English, French, Dutch
  var W = [
    // tabs and frame
    ["Roles", "Rôles", "Rollen"], ["Activity", "Activité", "Activiteit"], ["Close", "Fermer", "Sluiten"], ["Loading…", "Chargement…", "Laden…"],
    ["Saved ✓", "Enregistré ✓", "Opgeslagen ✓"], ["Removed ✓", "Retiré ✓", "Verwijderd ✓"],
    ["Cancel", "Annuler", "Annuleren"], ["Save", "Enregistrer", "Opslaan"], ["Edit", "Modifier", "Bewerken"], ["Remove", "Retirer", "Verwijderen"], ["Delete", "Supprimer", "Verwijderen"], ["Add", "Ajouter", "Toevoegen"],
    // shared pipeline
    ["Share a tender from my pipeline…", "Partager un marché de mon pipeline…", "Deel een aanbesteding uit mijn pipeline…"], ["Share with team", "Partager avec l'équipe", "Delen met team"],
    ["No tenders shared yet", "Aucun marché partagé", "Nog geen aanbestedingen gedeeld"],
    ["Track a tender in your own Pipeline, then pick it in the box above and press “Share with team”. Your colleagues will see it here.", "Suivez un marché dans votre propre Pipeline, choisissez-le dans la liste ci-dessus et appuyez sur « Partager avec l'équipe ». Vos collègues le verront ici.", "Volg een aanbesteding in uw eigen Pipeline, kies die in het vak hierboven en druk op ‘Delen met team’. Uw collega's zien die dan hier."],
    ["The team pipeline is not shared with your role", "Le pipeline de l'équipe n'est pas partagé avec votre rôle", "De teampipeline is niet gedeeld met uw rol"],
    ["Ask the team owner or an admin if you need to see it.", "Demandez au propriétaire de l'équipe ou à un administrateur si vous devez le voir.", "Vraag de teameigenaar of een beheerder als u die moet zien."],
    ["Tender", "Marché", "Aanbesteding"], ["Deadline", "Date limite", "Deadline"], ["Stage", "Étape", "Fase"], ["Owner", "Propriétaire", "Eigenaar"], ["Unassigned", "Non attribué", "Niet toegewezen"],
    ["No comments yet.", "Aucun commentaire.", "Nog geen opmerkingen."], ["Post", "Publier", "Plaatsen"], ["Add a comment", "Ajouter un commentaire", "Opmerking toevoegen"], ["Remove from team", "Retirer de l'équipe", "Uit team verwijderen"],
    // tasks
    ["No tender", "Aucun marché", "Geen aanbesteding"], ["Add task", "Ajouter la tâche", "Taak toevoegen"], ["Task", "Tâche", "Taak"], ["Assigned to", "Attribuée à", "Toegewezen aan"], ["Due", "Échéance", "Uiterlijk"],
    ["No tasks yet", "Aucune tâche", "Nog geen taken"], ["Open the quote request", "Ouvrir la demande de devis", "Offerteaanvraag openen"], ["Done", "Terminé", "Klaar"],
    ["Type what needs doing above, choose who does it and a due date, then press “Add task”.", "Indiquez ci-dessus ce qu'il faut faire, choisissez qui s'en charge et une échéance, puis appuyez sur « Ajouter la tâche ».", "Typ hierboven wat er moet gebeuren, kies wie het doet en een datum, en druk op ‘Taak toevoegen’."],
    ["New task, e.g. Draft the method statement", "Nouvelle tâche, p. ex. Rédiger le mémoire technique", "Nieuwe taak, bijv. Plan van aanpak schrijven"],
    // members
    ["Invite people", "Inviter des personnes", "Mensen uitnodigen"], ["Send invitation", "Envoyer l'invitation", "Uitnodiging versturen"], ["Team members", "Membres de l'équipe", "Teamleden"], ["(You)", "(Vous)", "(U)"],
    ["They get an email. Someone without a TenderFlow account can sign up with that email and join.", "La personne reçoit un e-mail. Sans compte TenderFlow, elle peut s'inscrire avec cette adresse et rejoindre l'équipe.", "Zij krijgen een e-mail. Wie geen TenderFlow-account heeft, kan zich met dat adres aanmelden en meedoen."],
    ["Permissions", "Autorisations", "Rechten"], ["Leave", "Quitter", "Verlaten"], ["Delete this team", "Supprimer cette équipe", "Dit team verwijderen"], ["Waiting to join", "En attente", "Wacht op deelname"], ["Resend", "Renvoyer", "Opnieuw versturen"],
    ["Roles decide what each person can do; open Roles to change them. \"Custom\" means the person has their own changes on top of their role.", "Les rôles définissent ce que chacun peut faire ; ouvrez Rôles pour les modifier. « Personnalisé » signifie que la personne a ses propres changements en plus de son rôle.", "Rollen bepalen wat iemand kan doen; open Rollen om ze te wijzigen. ‘Aangepast’ betekent dat iemand eigen wijzigingen heeft boven op de rol."],
    ["Their email", "Son e-mail", "Hun e-mail"], ["Role", "Rôle", "Rol"], ["Custom", "Personnalisé", "Aangepast"],
    ["Admin", "Administrateur", "Beheerder"], ["Member", "Membre", "Lid"], ["Viewer", "Lecteur", "Lezer"], ["Bid Manager", "Responsable des offres", "Bidmanager"], ["Bid Writer", "Rédacteur d'offres", "Bidschrijver"], ["Finance", "Finances", "Financiën"],
    // roles
    ["Locked", "Verrouillé", "Vergrendeld"], ["+ New role", "+ Nouveau rôle", "+ Nieuwe rol"], ["Rename", "Renommer", "Naam wijzigen"], ["Hide", "Masquer", "Verbergen"], ["Use role", "Utiliser le rôle", "Rol gebruiken"], ["Nobody has this role yet.", "Personne n'a encore ce rôle.", "Nog niemand heeft deze rol."],
    ["Tick what each role can do. People get their role's permissions; you can also change single permissions for one person in Members.", "Cochez ce que chaque rôle peut faire. Chacun reçoit les autorisations de son rôle ; vous pouvez aussi en modifier une pour une seule personne dans Membres.", "Vink aan wat elke rol kan doen. Mensen krijgen de rechten van hun rol; onder Leden kunt u ook losse rechten voor één persoon wijzigen."],
    ["Everything except deleting the team.", "Tout, sauf supprimer l'équipe.", "Alles behalve het team verwijderen."], ["Save permissions", "Enregistrer les autorisations", "Rechten opslaan"], ["Undo changes", "Annuler les changements", "Wijzigingen ongedaan maken"],
    ["Team pipeline", "Pipeline de l'équipe", "Teampipeline"], ["Team suppliers", "Fournisseurs de l'équipe", "Teamleveranciers"], ["AI work", "Travail IA", "AI-werk"], ["Market intelligence", "Veille de marché", "Marktinformatie"], ["Billing", "Facturation", "Facturering"], ["Exports & integrations", "Exports et intégrations", "Exports en koppelingen"], ["Team admin", "Administration de l'équipe", "Teambeheer"],
    ["See the team pipeline, comments and tasks", "Voir le pipeline, les commentaires et les tâches de l'équipe", "Teampipeline, opmerkingen en taken zien"], ["Share tenders with the team", "Partager des marchés avec l'équipe", "Aanbestedingen met het team delen"],
    ["Change a tender's stage and owner", "Changer l'étape et le propriétaire d'un marché", "Fase en eigenaar van een aanbesteding wijzigen"], ["Remove tenders someone else shared", "Retirer des marchés partagés par d'autres", "Aanbestedingen van anderen verwijderen"],
    ["Comment on team tenders", "Commenter les marchés de l'équipe", "Reageren op teamaanbestedingen"], ["Add, edit and tick off tasks", "Ajouter, modifier et cocher des tâches", "Taken toevoegen, bewerken en afvinken"],
    ["See the team's supplier list and contacts", "Voir la liste des fournisseurs et leurs contacts", "Leverancierslijst en contacten van het team zien"], ["Add and edit suppliers and their contacts", "Ajouter et modifier des fournisseurs et leurs contacts", "Leveranciers en contacten toevoegen en bewerken"],
    ["Delete suppliers, import and export the list", "Supprimer des fournisseurs, importer et exporter la liste", "Leveranciers verwijderen, lijst importeren en exporteren"], ["Email suppliers and log calls and notes", "Écrire aux fournisseurs, noter les appels et remarques", "Leveranciers mailen, gesprekken en notities vastleggen"],
    ["Ask suppliers for quotes, with the requirement documents", "Demander des devis avec les documents du besoin", "Offertes aanvragen met de bijbehorende documenten"], ["Choose the winning quote", "Choisir le devis retenu", "De winnende offerte kiezen"],
    ["Run tender summaries", "Lancer des résumés de marchés", "Samenvattingen maken"], ["Run AI fit scores", "Lancer des scores d'adéquation IA", "AI-matchscores maken"], ["Run analysis and deep analysis", "Lancer des analyses et analyses approfondies", "Analyses en diepteanalyses maken"],
    ["Write clarification questions", "Rédiger des questions de clarification", "Verduidelijkingsvragen schrijven"], ["Generate and rework bid responses", "Générer et retravailler des réponses", "Inschrijvingen maken en herwerken"], ["Download proposals, packs and AI documents", "Télécharger offres, dossiers et documents IA", "Voorstellen, pakketten en AI-documenten downloaden"],
    ["Buyer intelligence", "Infos acheteurs", "Koperinformatie"], ["Supplier intelligence", "Infos fournisseurs", "Leveranciersinformatie"], ["Planning leads", "Projets d'urbanisme", "Bouwplannen"], ["Funding", "Financements", "Financiering"], ["Send outreach emails", "Envoyer des e-mails de prospection", "Acquisitiemails versturen"],
    ["Buy credits and manage the plan", "Acheter des crédits et gérer l'abonnement", "Credits kopen en abonnement beheren"], ["Export pipelines as CSV", "Exporter les pipelines en CSV", "Pipelines als CSV exporteren"], ["Set up the calendar feed and webhooks", "Configurer le calendrier et les webhooks", "Agendafeed en webhooks instellen"],
    ["Invite and remove people", "Inviter et retirer des personnes", "Mensen uitnodigen en verwijderen"], ["Change people's roles and their own permissions", "Modifier les rôles et autorisations de chacun", "Rollen en rechten van mensen wijzigen"], ["Create and edit roles", "Créer et modifier des rôles", "Rollen maken en bewerken"], ["See the activity log", "Voir le journal d'activité", "Activiteitenlog zien"],
    // activity
    ["Everyone", "Tout le monde", "Iedereen"], ["When (UTC)", "Quand (UTC)", "Wanneer (UTC)"], ["What happened", "Ce qui s'est passé", "Wat er gebeurde"], ["Nothing yet", "Rien pour l'instant", "Nog niets"],
    ["Changes to roles, permissions, people and invitations are listed here.", "Les changements de rôles, d'autorisations, de personnes et d'invitations sont listés ici.", "Wijzigingen in rollen, rechten, mensen en uitnodigingen staan hier."],
    ["created the team", "a créé l'équipe", "maakte het team"], ["added", "a ajouté", "voegde toe:"], ["removed", "a retiré", "verwijderde"], ["left the team", "a quitté l'équipe", "verliet het team"], ["changed the role of", "a changé le rôle de", "wijzigde de rol van"], ["changed the permissions of", "a changé les autorisations de", "wijzigde de rechten van"],
    ["created the role", "a créé le rôle", "maakte de rol"], ["changed the role", "a modifié le rôle", "wijzigde de rol"], ["deleted the role", "a supprimé le rôle", "verwijderde de rol"], ["invited", "a invité", "nodigde uit:"], ["resent the invitation to", "a renvoyé l'invitation à", "stuurde de uitnodiging opnieuw aan"], ["cancelled the invitation to", "a annulé l'invitation de", "trok de uitnodiging in van"], ["joined the team", "a rejoint l'équipe", "werd lid van het team"], ["declined the invitation", "a refusé l'invitation", "wees de uitnodiging af"],
    ["added the supplier", "a ajouté le fournisseur", "voegde leverancier toe:"], ["deleted the supplier", "a supprimé le fournisseur", "verwijderde de leverancier"], ["changed the status of", "a changé le statut de", "wijzigde de status van"], ["changed \"do not contact\" for", "a modifié « ne pas contacter » pour", "wijzigde ‘niet benaderen’ voor"], ["added a document for", "a ajouté un document pour", "voegde een document toe voor"], ["renewed a document for", "a renouvelé un document pour", "vernieuwde een document voor"], ["removed a document from", "a retiré un document de", "verwijderde een document van"], ["rated", "a noté", "beoordeelde"], ["removed a rating of", "a retiré une note de", "verwijderde een beoordeling van"], ["used the AI agent to call", "a appelé avec l'agent IA", "belde met de AI-agent:"], ["imported", "a importé", "importeerde"], ["emailed", "a écrit à", "mailde"],
    ["closed the quote request", "a fermé la demande de devis", "sloot de offerteaanvraag"], ["reopened the quote request", "a rouvert la demande de devis", "heropende de offerteaanvraag"], ["Deadline passed", "Date limite dépassée", "Deadline verstreken"],
    ["created the quote request", "a créé la demande de devis", "maakte de offerteaanvraag"], ["sent the quote request", "a envoyé la demande de devis", "verstuurde de offerteaanvraag"], ["deleted the quote request", "a supprimé la demande de devis", "verwijderde de offerteaanvraag"], ["changed the automatic reminder for", "a modifié le rappel automatique de", "wijzigde de automatische herinnering voor"], ["sent the automatic reminder for", "a envoyé le rappel automatique de", "stuurde de automatische herinnering voor"], ["chose a quote for", "a choisi un devis pour", "koos een offerte voor"], ["took back the chosen quote for", "a annulé le devis choisi pour", "trok de gekozen offerte in voor"], ["used the chosen quote in the bid for", "a utilisé le devis choisi dans l'offre pour", "gebruikte de gekozen offerte in de inschrijving voor"],
    ["a supplier", "un fournisseur", "een leverancier"], ["Added by hand", "Ajouté à la main", "Handmatig toegevoegd"], ["From a CSV file", "Depuis un fichier CSV", "Uit een CSV-bestand"], ["From Supplier intelligence", "Depuis Infos fournisseurs", "Uit Leveranciersinformatie"],
    // suppliers
    ["Suppliers", "Fournisseurs", "Leveranciers"], ["Quote requests", "Demandes de devis", "Offerteaanvragen"], ["Any status", "Tous les statuts", "Elke status"], ["New", "Nouveau", "Nieuw"], ["Approved", "Approuvé", "Goedgekeurd"], ["Preferred", "Privilégié", "Voorkeur"], ["Blocked", "Bloqué", "Geblokkeerd"], ["All companies", "Toutes les entreprises", "Alle bedrijven"], ["Any trade", "Tous les métiers", "Elk vakgebied"],
    ["Any contact details", "Toutes coordonnées", "Alle contactgegevens"], ["Has an email", "Avec e-mail", "Met e-mail"], ["Has a phone", "Avec téléphone", "Met telefoon"], ["No way to contact", "Sans coordonnées", "Geen contactgegevens"], ["+ Add supplier", "+ Ajouter un fournisseur", "+ Leverancier toevoegen"], ["Add from Supplier intelligence", "Ajouter depuis Infos fournisseurs", "Toevoegen uit Leveranciersinformatie"], ["Import CSV", "Importer un CSV", "CSV importeren"], ["Export CSV", "Exporter en CSV", "CSV exporteren"],
    ["Supplier", "Fournisseur", "Leverancier"], ["Companies", "Entreprises", "Bedrijven"], ["Main contact", "Contact principal", "Hoofdcontact"], ["Last contact", "Dernier contact", "Laatste contact"], ["Status", "Statut", "Status"], ["Rating", "Note", "Beoordeling"], ["Email", "E-mail", "E-mail"], ["Call", "Appeler", "Bellen"], ["Never", "Jamais", "Nooit"], ["Any", "Toutes", "Alle"], ["Contact on record", "Contact connu", "Bekend contact"], ["None on record", "Aucun connu", "Geen bekend"], ["SME", "PME", "Mkb"],
    ["Suggested suppliers for", "Fournisseurs suggérés pour", "Voorgestelde leveranciers voor"], ["Companies that won public contracts for the same kind of work, from Supplier intelligence. Specialists come first.", "Entreprises ayant remporté des marchés publics du même type, d'après Infos fournisseurs. Les spécialistes d'abord.", "Bedrijven die overheidsopdrachten voor hetzelfde soort werk wonnen, uit Leveranciersinformatie. Specialisten eerst."], ["Words from the company profile:", "Mots du profil de l'entreprise :", "Woorden uit het bedrijfsprofiel:"],
    ["Search name, trade, contact, notes…", "Rechercher nom, métier, contact, notes…", "Zoek naam, vakgebied, contact, notities…"], ["No suppliers yet", "Aucun fournisseur", "Nog geen leveranciers"], ["Loading suppliers…", "Chargement des fournisseurs…", "Leveranciers laden…"], ["Not rated", "Sans note", "Niet beoordeeld"],
    // quote requests
    ["No quote requests yet", "Aucune demande de devis", "Nog geen offerteaanvragen"], ["Loading quote requests…", "Chargement des demandes de devis…", "Offerteaanvragen laden…"], ["Request", "Demande", "Aanvraag"], ["Reply by", "Réponse avant le", "Antwoord vóór"], ["Replies", "Réponses", "Antwoorden"], ["Quotes", "Devis", "Offertes"], ["Suppliers asked", "Fournisseurs consultés", "Gevraagde leveranciers"], ["Send to suppliers", "Envoyer aux fournisseurs", "Naar leveranciers sturen"], ["Title", "Titre", "Titel"], ["Notes", "Notes", "Notities"], ["Total", "Total", "Totaal"], ["VAT", "TVA", "Btw"], ["Message", "Message", "Bericht"], ["Subject", "Objet", "Onderwerp"], ["Preview", "Aperçu", "Voorbeeld"],
    ["Draft", "Brouillon", "Concept"], ["Sent", "Envoyée", "Verzonden"], ["Closed", "Close", "Gesloten"],
    // no team yet
    ["Name your team", "Nommez votre équipe", "Geef uw team een naam"], ["What is your team called?", "Quel est le nom de votre équipe ?", "Hoe heet uw team?"], ["Join team", "Rejoindre l'équipe", "Lid worden"], ["Decline", "Refuser", "Weigeren"], ["Invite your colleagues", "Invitez vos collègues", "Nodig uw collega's uit"], ["Nobody added yet.", "Personne n'a encore été ajouté.", "Nog niemand toegevoegd."], ["Add colleague", "Ajouter un collègue", "Collega toevoegen"], ["Skip for now", "Passer pour l'instant", "Nu overslaan"], ["Finish", "Terminer", "Afronden"], ["Their sign-in email", "Son e-mail de connexion", "Hun inlogadres"], ["What can they do?", "Que peut faire cette personne ?", "Wat mag deze persoon?"]
  ];
  // Lines with a number or a name in them. $1, $2 are kept as they are; {1} is translated too when it is a known phrase.
  var P = [
    [/^(\d+) days? overdue$/, "Retard : $1 j", "$1 dag(en) te laat"],
    [/^Shared pipeline \((\d+)\)$/, "Pipeline partagé ($1)", "Gedeelde pipeline ($1)"], [/^Tasks \((\d+) open\)$/, "Tâches ($1 en cours)", "Taken ($1 open)"], [/^Tasks$/, "Tâches", "Taken"], [/^Suppliers \((\d+)\)$/, "Fournisseurs ($1)", "Leveranciers ($1)"], [/^Members \((\d+)\)$/, "Membres ($1)", "Leden ($1)"], [/^Members$/, "Membres", "Leden"],
    [/^Your role: (.+)$/, "Votre rôle : {1}", "Uw rol: {1}"], [/^People \((\d+)\)$/, "Personnes ($1)", "Mensen ($1)"], [/^Permissions \((\d+)\)$/, "Autorisations ($1)", "Rechten ($1)"],
    [/^All permissions · (\d+) (?:person|people)$/, "Toutes les autorisations · $1 pers.", "Alle rechten · $1 pers."], [/^(\d+) permissions? · (\d+) (?:person|people)$/, "$1 autorisations · $2 pers.", "$1 rechten · $2 pers."],
    [/^(.+) · (\d+) credits this month$/, "$1 · $2 crédits ce mois-ci", "$1 · $2 credits deze maand"], [/^Comments \((\d+)\)$/, "Commentaires ($1)", "Opmerkingen ($1)"],
    [/^(\d+) suppliers?$/, "$1 fournisseur(s)", "$1 leverancier(s)"], [/^Follow-up (.+)$/, "Relance $1", "Opvolgen $1"], [/^(Quote|Email|Call|Note) · (\d+) days? ago$/, "{1} · il y a $2 j", "{1} · $2 d geleden"], [/^(Quote|Email|Call|Note) · today$/, "{1} · aujourd'hui", "{1} · vandaag"],
    [/^Won (\d+) public contracts? matching (.+)$/, "$1 marchés publics remportés : $2", "$1 overheidsopdrachten gewonnen: $2"], [/^For example: (.+) \((\d{1,2} [A-Z][a-z]{2} \d{4})\)$/, "Par exemple : $1 ({2})", "Bijvoorbeeld: $1 ({2})"], [/^For example: (.+)$/, "Par exemple : $1", "Bijvoorbeeld: $1"], [/^Do not contact: on$/, "Ne pas contacter : oui", "Niet benaderen: aan"], [/^Do not contact: off$/, "Ne pas contacter : non", "Niet benaderen: uit"]
  ];
  var EXTRA = { Quote: ["Devis", "Offerte"], Note: ["Note", "Notitie"] };
  // the supplier, quote and set-up forms: team-i18n-forms.js
  var more = typeof module === "object" && module.exports ? require("./team-i18n-forms.js") : root.TFTeamFormWords;
  if (more) { W = W.concat(more.words); P = P.concat(more.lines); }
  // the filters and headings of the other pages: page-i18n-words.js (after the Team words, which win for a phrase in both)
  var pages = typeof module === "object" && module.exports ? require("./page-i18n-words.js") : root.TFPageWords;
  if (pages) { W = W.concat(pages.words); P = P.concat(pages.lines); }
  var MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  var MONTHS_IN = [["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."], ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"]];
  var DAYS = "Mon Tues Wednes Thurs Fri Satur Sun".split(" ");
  var DAYS_IN = ["lundi mardi mercredi jeudi vendredi samedi dimanche".split(" "), "maandag dinsdag woensdag donderdag vrijdag zaterdag zondag".split(" ")];
  var IDX = { fr: 1, nl: 2 }, MAP = {};
  W.forEach(function (w) { if (!MAP[w[0]]) MAP[w[0]] = w; });

  function phrase(text, lang) {
    var n = IDX[lang], core = String(text).replace(/\s+/g, " ").trim();
    if (!n || !core) return text;
    if (core.indexOf("· ") === 0) return text.replace(core.slice(2), function (rest) { return phrase(rest, lang); });
    var out = MAP[core] && MAP[core][n];
    var day = !out && /^(?:(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day )?(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:uary|ruary|ch|il|e|y|ust|tember|ober|ember)?( \d{4}(?:, \d{2}:\d{2})?)?$/.exec(core);
    if (day) out = (day[1] ? DAYS_IN[n - 1][DAYS.indexOf(day[1])] + " " : "") + day[2] + " " + MONTHS_IN[n - 1][MONTHS.indexOf(day[3])] + (day[4] || "");
    if (!out) for (var i = 0; i < P.length && !out; i++) {
      var m = P[i][0].exec(core);
      if (m) out = P[i][n].replace(/\$(\d)|\{(\d)\}/g, function (all, keep, tr) {
        if (keep) return m[keep];
        return EXTRA[m[tr]] ? EXTRA[m[tr]][n - 1] : phrase(m[tr], lang);
      });
    }
    // "No. 01234567 · Essex": each part on its own
    if (!out && core.indexOf(" · ") > 0) { var parts = core.split(" · "), said = parts.map(function (x) { return phrase(x, lang); }); if (said.join() !== parts.join()) out = said.join(" · "); }
    return out ? /^\s*/.exec(text)[0] + out + /\s*$/.exec(text)[0] : text;
  }
  if (typeof module === "object" && module.exports) { module.exports = { phrase: phrase, words: W }; return; }

  var ATTRS = ["placeholder", "title", "aria-label"], kept = new WeakMap(), watching = new WeakSet();
  function lang() { try { return state.lang || "en"; } catch (e) { return "en"; } }
  function swap(node, key, value, set) {
    var k = kept.get(node); if (!k) { k = {}; kept.set(node, k); }
    if (!k[key] || k[key].shown !== value) k[key] = { english: value, shown: value };   // the page drew something new
    var want = phrase(k[key].english, lang());
    if (want !== value) { k[key].shown = want; set(want); }
  }
  function textNode(n) {
    var el = n.parentElement;
    if (!el || /^(STYLE|SCRIPT|TEXTAREA)$/.test(el.tagName)) return;
    if (el.closest(".ts-ebody,.rq-scope,.ts-name,.dash-card__title,.dash-needs__title,.dash-list__title,.funding-matching select")) return;   // a message, a scope or a supplier's name is the team's own text
    // an option without a value sends its text to the server; bold names and typed notes are data
    if (el.tagName === "OPTION" && !el.hasAttribute("value")) return;
    swap(n, "text", n.nodeValue, function (v) { n.nodeValue = v; });
  }
  function apply(from) {
    if (from.nodeType === 3) { textNode(from); return; }
    if (from.nodeType !== 1) return;
    var w = document.createTreeWalker(from, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) textNode(w.currentNode);
    var els = Array.prototype.slice.call(from.querySelectorAll("[placeholder],[title],[aria-label]")); els.push(from);
    els.forEach(function (el) { ATTRS.forEach(function (a) { var v = el.getAttribute(a); if (v) swap(el, a, v, function (x) { el.setAttribute(a, x); }); }); });
  }
  function watch(el) {
    if (watching.has(el)) return;
    watching.add(el);
    apply(el);
    new MutationObserver(function (list) {
      list.forEach(function (m) { if (m.type === "characterData") textNode(m.target); else m.addedNodes.forEach(apply); });
    }).observe(el, { childList: true, subtree: true, characterData: true });
  }
  // the Team page and its windows are added straight to <body>
  var PARTS = [".tm-ov"].concat(pages ? pages.where : []).join(",");
  function look() { document.querySelectorAll(PARTS).forEach(watch); }
  function start() {
    look();
    new MutationObserver(look).observe(document.body, { childList: true });
    var shell = document.querySelector(".tf-main"); if (shell) new MutationObserver(look).observe(shell, { childList: true });
    root.addEventListener("tf:lang", function () { document.querySelectorAll(PARTS).forEach(apply); });
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})(typeof window !== "undefined" ? window : this);

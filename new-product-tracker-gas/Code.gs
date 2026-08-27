/**
 * ============================================================================
 *  GLOVO CI - NEW PRODUCT SALES TRACKER
 *  Moteur d'arbitrage des nouveaux produits sur cycle hebdomadaire
 * ============================================================================
 *
 *  Regle metier (raisonnement 100% en SEMAINES, aucune arithmetique en jours) :
 *
 *    Soit We la semaine d'entree en stock du SKU (colonne G du tracker).
 *
 *    1) Fenetre d'evaluation initiale : EVALUATION_WEEKS semaines pleines
 *       a partir de We (We .. We+3 si COUNT_ENTRY_WEEK = true).
 *       Le verdict n'est rendu que lorsque la derniere semaine de la fenetre
 *       est cloturee. Avant cela le SKU est PENDING.
 *
 *    2) Cumul des ventes sur la fenetre initiale :
 *         < 15        -> DISCONTINUED  (produit non pertinent, a delister)
 *         >= 15 et <30 -> EXTENDED     (rallonge de EXTENSION_WEEKS semaines)
 *         >= 30       -> KEPT          (produit maintenu)
 *
 *    3) Rallonge : EXTENSION_WEEKS semaines supplementaires.
 *       Reevaluation une fois la derniere semaine de rallonge cloturee,
 *       sur le CUMUL TOTAL depuis l'entree en stock (6 semaines au total) :
 *         >= 30 -> KEPT
 *         sinon -> DISCONTINUED
 *
 *  Toute la mecanique temporelle repose sur un index de semaine absolu
 *  (voir weekAbsIndex_), ce qui rend le passage d'annee (W52/W53 -> W01)
 *  transparent.
 *
 *  Le code ne contient AUCUN index de colonne ni nom d'onglet en dur dans la
 *  logique metier : tout passe par CONFIG et par la resolution dynamique des
 *  en-tetes (resolveColumns_). L'ajout d'une semaine ou d'un SKU dans le
 *  fichier source ne demande aucune modification de code.
 * ============================================================================
 */


/* ==========================================================================
 * 1. CONFIGURATION  -  seul bloc a modifier en cas d'evolution du fichier
 * ========================================================================== */

var CONFIG = {

  /* --- Source de donnees ------------------------------------------------ */

  // ID du Google Sheet tracker. Laisser vide ('') si le script est LIE au
  // fichier (Extensions > Apps Script depuis le Sheet) : le script utilisera
  // alors automatiquement le fichier auquel il est rattache.
  SPREADSHEET_ID: '1kG07d4f0AM797qgqFlU1y9mDWibkkbUuLRZCu8cHYUM',

  // Onglet a analyser. Trois modes, evalues dans cet ordre :
  //   1. SHEET_NAME non vide  -> recherche par nom (insensible casse/accents)
  //   2. SHEET_GID non nul    -> recherche par gid (le #gid=... de l'URL)
  //   3. sinon                -> premier onglet visible du classeur
  SHEET_NAME: '',
  SHEET_GID: 404576999,

  // Ligne d'en-tete. 0 = detection automatique (ligne la plus "remplie"
  // parmi les MAX_HEADER_SCAN_ROWS premieres lignes).
  HEADER_ROW: 0,
  MAX_HEADER_SCAN_ROWS: 10,

  // Premiere ligne de donnees. 0 = HEADER_ROW + 1.
  FIRST_DATA_ROW: 0,


  /* --- Regle metier ----------------------------------------------------- */

  EVALUATION_WEEKS: 4,        // fenetre initiale, en semaines (ex-"30 jours")
  EXTENSION_WEEKS: 2,         // rallonge accordee, en semaines
  THRESHOLD_DISCONTINUE: 15,  // sous ce seuil -> delistage immediat
  THRESHOLD_KEEP: 30,         // a partir de ce seuil -> produit maintenu

  // true  : la semaine d'entree compte comme 1re semaine du cycle (We..We+3)
  // false : le cycle demarre la semaine suivante          (We+1..We+4)
  COUNT_ENTRY_WEEK: true,

  // true : seules les semaines CLOTUREES sont prises en compte pour rendre
  //        un verdict (la semaine en cours est ignoree car incomplete).
  ONLY_CLOSED_WEEKS: true,

  // Semaine de reference pour "aujourd'hui". Vide = semaine ISO courante.
  // Utile pour rejouer un arbitrage a une date passee : ex. '2026-W22'.
  CURRENT_WEEK_OVERRIDE: '',

  // Annee par defaut quand les en-tetes de semaines ne portent pas d'annee
  // (ex. 'W16'). 0 = annee courante. Une passe de reparation monotone
  // (repairMonotonicWeeks_) corrige automatiquement les bascules d'annee.
  DEFAULT_WEEK_YEAR: 0,


  /* --- Resolution dynamique des colonnes -------------------------------- */
  //
  // Pour chaque champ : liste d'alias d'en-tete (comparaison insensible a la
  // casse, aux accents, aux espaces et a la ponctuation) et lettre de repli
  // utilisee si aucun alias ne matche. Mettre fallback a '' pour rendre la
  // colonne strictement obligatoire par libelle.

  COLUMNS: {
    sku: {
      label: 'SKU',
      required: true,
      fallback: '',
      aliases: ['SKU', 'SKU ID', 'ID SKU', 'CODE SKU', 'PRODUCT ID',
                'PRODUCT CODE', 'REFERENCE', 'REF', 'CODE PRODUIT',
                'ID PRODUIT', 'EAN', 'BARCODE', 'CODE BARRE']
    },
    productName: {
      label: 'Nom du produit',
      required: false,
      fallback: '',
      aliases: ['PRODUCT NAME', 'PRODUCT', 'NOM PRODUIT', 'NOM DU PRODUIT',
                'LIBELLE', 'LIBELLE PRODUIT', 'DESCRIPTION', 'ARTICLE',
                'PRODUIT', 'NAME']
    },
    entryWeek: {
      label: 'Semaine d\'entree en stock',
      required: true,
      fallback: 'G',            // colonne G, conformement au tracker actuel
      aliases: ['SEMAINE ENTREE EN STOCK', 'SEMAINE D ENTREE EN STOCK',
                'SEMAINE ENTREE STOCK', 'SEMAINE D ENTREE STOCK',
                'ENTREE EN STOCK', 'ENTREE STOCK', 'SEMAINE ENTREE',
                'STOCK ENTRY WEEK', 'ENTRY WEEK', 'WEEK IN STOCK',
                'WEEK OF ENTRY', 'IN STOCK WEEK', 'SEMAINE DE CREATION',
                'SEMAINE AJOUT', 'SEMAINE']
    },
    category: {
      label: 'Categorie',
      required: false,
      fallback: '',
      aliases: ['CATEGORY', 'CATEGORIE', 'SUBCATEGORY', 'SOUS CATEGORIE',
                'FAMILLE', 'RAYON']
    },
    supplier: {
      label: 'Fournisseur',
      required: false,
      fallback: '',
      aliases: ['SUPPLIER', 'FOURNISSEUR', 'VENDOR', 'MARQUE', 'BRAND']
    },
    store: {
      label: 'Store / MFC',
      required: false,
      fallback: '',
      aliases: ['STORE', 'MFC', 'STORE NAME', 'MAGASIN', 'SITE', 'CITY',
                'STORE ADDRESS', 'POINT DE VENTE']
    }
  },

  /* --- Deploiement Google Workspace (compte pro) ------------------------ */
  //
  // Bloc a ajuster une seule fois, au moment de publier l'application sur le
  // compte professionnel. Rien d'autre dans le code ne depend de ces valeurs.

  DEPLOYMENT: {

    // Compte qui heberge le projet Apps Script et execute les appels au
    // Sheet. Purement informatif : sert aux messages de diagnostic et a
    // l'affichage dans l'interface, pour reperer immediatement une execution
    // lancee depuis le mauvais compte.
    OWNER_EMAIL: 'cheriff.ouattara@glovoapp.com',

    // Fuseau utilise pour horodater les analyses et les noms de fichiers
    // exportes. Renseigne ici plutot que laisse au parametrage du projet
    // Apps Script, qui est souvent reste sur le fuseau par defaut du compte.
    // Vide = fuseau du projet Apps Script.
    TIMEZONE: 'Africa/Abidjan',

    // Filtrage applicatif des utilisateurs autorises a ouvrir la Web App.
    // Il vient EN PLUS du controle d'acces de Google, pas a sa place : il
    // protege le cas ou l'application est publiee avec l'acces "Toute
    // personne disposant du lien".
    //
    //   ALLOWED_DOMAINS : domaines autorises, sans le @
    //   ALLOWED_USERS   : adresses autorisees a titre individuel
    //
    // Laisser les DEUX listes vides desactive completement le filtrage.
    ALLOWED_DOMAINS: ['glovoapp.com'],
    ALLOWED_USERS: [],

    // Nom du menu ajoute dans le Sheet quand le script y est lie.
    // Vide = aucun menu.
    MENU_NAME: 'Glovo Tracker'
  },


  // Colonnes a exclure d'office de la detection des semaines de ventes,
  // meme si leur en-tete ressemble a un libelle de semaine.
  WEEK_COLUMN_BLACKLIST: ['TOTAL', 'CUMUL', 'SOMME', 'MOYENNE', 'AVERAGE',
                          'AVG', 'STATUT', 'STATUS', 'STOCK', 'PRIX', 'PRICE',
                          'MARGE', 'MARGIN', 'COMMENTAIRE', 'COMMENT']
};


/* ==========================================================================
 * 2. POINT D'ENTREE WEB APP
 * ========================================================================== */

/**
 * Sert l'interface de la Web App.
 *
 * Deploiement recommande sur le compte professionnel :
 *   Deployer > Nouveau deploiement > Application Web
 *   Executer en tant que : moi (cf. CONFIG.DEPLOYMENT.OWNER_EMAIL)
 *   Qui a acces : toute personne de l'organisation glovoapp.com
 *
 * Si la politique du domaine impose l'acces "Toute personne disposant du
 * lien", le filtrage applicatif de checkAccess() prend le relais.
 */
function doGet() {
  var access = checkAccess();
  if (!access.allowed) {
    return HtmlService.createHtmlOutput(deniedHtml_(access))
      .setTitle('Acces refuse')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Glovo CI - New Product Tracker')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Menu ajoute dans le Sheet quand le script y est lie. Permet aux
 * utilisateurs du tracker d'ouvrir l'arbitrage sans passer par l'URL de la
 * Web App. Sans effet si le script est deploye en projet autonome.
 */
function onOpen() {
  if (!CONFIG.DEPLOYMENT.MENU_NAME) return;
  try {
    SpreadsheetApp.getUi()
      .createMenu(CONFIG.DEPLOYMENT.MENU_NAME)
      .addItem('Ouvrir l\'arbitrage', 'openDialog')
      .addSeparator()
      .addItem('Verifier mon acces', 'showAccessToast')
      .addToUi();
  } catch (e) {
    // Projet autonome, ou execution sans interface : aucun menu a installer.
  }
}

/** Ouvre l'interface dans une fenetre modale, depuis le menu du Sheet. */
function openDialog() {
  var access = checkAccess();
  var html = access.allowed
    ? HtmlService.createTemplateFromFile('Index').evaluate()
    : HtmlService.createHtmlOutput(deniedHtml_(access));
  SpreadsheetApp.getUi().showModalDialog(
    html.setWidth(1400).setHeight(860), 'New Product Tracker - Arbitrage');
}

/** Affiche le compte courant dans un toast du Sheet. */
function showAccessToast() {
  var a = checkAccess();
  SpreadsheetApp.getActiveSpreadsheet().toast(
    'Compte connecte : ' + (a.viewer || 'inconnu') +
    ' | execution : ' + (a.effective || 'inconnu') +
    ' | ' + (a.allowed ? 'acces autorise' : 'acces refuse'),
    CONFIG.DEPLOYMENT.MENU_NAME || 'Acces', 8);
}


/* ==========================================================================
 * 2 bis. CONTROLE D'ACCES ET DIAGNOSTIC DE COMPTE
 * ========================================================================== */

/**
 * Determine si l'utilisateur courant a le droit d'ouvrir l'application.
 *
 *   viewer    : compte qui consulte la page (vide si Google ne le transmet
 *               pas, ce qui arrive avec un acces public non authentifie)
 *   effective : compte au nom duquel le script s'execute et lit le Sheet
 *
 * Retourne { allowed, viewer, effective, reason, filtering }.
 */
function checkAccess() {
  var viewer = '';
  var effective = '';
  try { viewer = String(Session.getActiveUser().getEmail() || ''); } catch (e) {}
  try { effective = String(Session.getEffectiveUser().getEmail() || ''); } catch (e) {}

  var domains = (CONFIG.DEPLOYMENT.ALLOWED_DOMAINS || [])
    .map(function (d) { return String(d).toLowerCase().replace(/^@/, ''); })
    .filter(String);
  var users = (CONFIG.DEPLOYMENT.ALLOWED_USERS || [])
    .map(function (u) { return String(u).toLowerCase(); })
    .filter(String);

  if (!domains.length && !users.length) {
    return { allowed: true, viewer: viewer, effective: effective,
             filtering: false,
             reason: 'Filtrage applicatif desactive. Seul le parametre ' +
                     '"Qui a acces" du deploiement Google s\'applique.' };
  }

  if (!viewer) {
    return { allowed: false, viewer: '', effective: effective, filtering: true,
             reason: 'Google ne transmet pas l\'identite de l\'utilisateur a ' +
                     'l\'application. Cela arrive quand le deploiement est ' +
                     'publie en acces anonyme. Republie l\'application avec ' +
                     '"Qui a acces : toute personne de glovoapp.com", ou vide ' +
                     'CONFIG.DEPLOYMENT.ALLOWED_DOMAINS et ALLOWED_USERS pour ' +
                     'desactiver ce filtrage.' };
  }

  var lower = viewer.toLowerCase();
  var domain = lower.indexOf('@') === -1 ? '' : lower.split('@')[1];

  if (users.indexOf(lower) !== -1 || domains.indexOf(domain) !== -1) {
    return { allowed: true, viewer: viewer, effective: effective,
             filtering: true, reason: 'Acces autorise.' };
  }

  return { allowed: false, viewer: viewer, effective: effective, filtering: true,
           reason: 'Le compte ' + viewer + ' n\'est pas autorise. Domaines ' +
                   'admis : ' + (domains.join(', ') || 'aucun') +
                   (users.length ? '. Comptes admis : ' + users.join(', ') : '') + '.' };
}

/** Page servie a un utilisateur non autorise. */
function deniedHtml_(access) {
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  return '<!DOCTYPE html><meta charset="utf-8">' +
    '<div style="font:15px/1.6 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,' +
    'Arial,sans-serif;color:#16211F;max-width:620px;margin:70px auto;padding:0 24px">' +
    '<div style="width:44px;height:44px;border-radius:12px;background:#FFC244;' +
    'display:flex;align-items:center;justify-content:center;font-weight:800;' +
    'font-size:19px;margin-bottom:20px">G</div>' +
    '<h1 style="font-size:21px;margin:0 0 10px">Acces refuse</h1>' +
    '<p style="color:#6B7B78;margin:0 0 18px">' + esc(access.reason) + '</p>' +
    '<div style="background:#F5F8F7;border:1px solid #E2E9E7;border-radius:10px;' +
    'padding:14px 16px;font-size:13px;color:#6B7B78">' +
    'Compte connecte : <b style="color:#16211F">' + esc(access.viewer || 'non transmis') + '</b><br>' +
    'Execution du script : <b style="color:#16211F">' + esc(access.effective || 'inconnu') + '</b><br>' +
    'Proprietaire attendu : <b style="color:#16211F">' +
    esc(CONFIG.DEPLOYMENT.OWNER_EMAIL || 'non renseigne') + '</b>' +
    '</div></div>';
}

/**
 * Diagnostic complet de deploiement, a executer depuis l'editeur Apps Script
 * apres avoir installe le projet sur le compte professionnel. Verifie dans
 * l'ordre : le compte d'execution, le fuseau, l'acces au classeur, la
 * resolution des colonnes.
 */
function checkDeployment() {
  var a = checkAccess();
  Logger.log('Compte d\'execution      : %s', a.effective || 'inconnu');
  Logger.log('Compte consultant       : %s', a.viewer || 'non transmis (normal depuis l\'editeur)');
  Logger.log('Proprietaire attendu    : %s', CONFIG.DEPLOYMENT.OWNER_EMAIL || 'non renseigne');
  Logger.log('Filtrage applicatif     : %s', a.filtering ? 'actif' : 'desactive');
  Logger.log('Fuseau utilise          : %s', timezone_());

  if (CONFIG.DEPLOYMENT.OWNER_EMAIL && a.effective &&
      a.effective.toLowerCase() !== String(CONFIG.DEPLOYMENT.OWNER_EMAIL).toLowerCase()) {
    Logger.log('ATTENTION : le script s\'execute sous %s alors que le compte ' +
               'attendu est %s. Reinstalle le projet sur le bon compte, sinon ' +
               'les lectures du Sheet se feront avec les mauvais droits.',
               a.effective, CONFIG.DEPLOYMENT.OWNER_EMAIL);
  }

  try {
    var ss = openSpreadsheet_();
    Logger.log('Classeur accessible     : %s', ss.getName());
    var sheet = resolveSheet_(ss);
    Logger.log('Onglet resolu           : %s (gid %s)', sheet.getName(), sheet.getSheetId());
  } catch (e) {
    Logger.log('ECHEC d\'acces au classeur : %s', e.message);
    return;
  }

  try {
    testColumnResolution();
  } catch (e) {
    Logger.log('ECHEC de resolution des colonnes : %s', e.message);
  }
}

/** Informations de session renvoyees a l'interface. */
function getSession() {
  var a = checkAccess();
  return {
    viewer: a.viewer,
    effective: a.effective,
    owner: CONFIG.DEPLOYMENT.OWNER_EMAIL || '',
    timezone: timezone_(),
    filtering: a.filtering,
    ownerMismatch: !!(CONFIG.DEPLOYMENT.OWNER_EMAIL && a.effective &&
      a.effective.toLowerCase() !== String(CONFIG.DEPLOYMENT.OWNER_EMAIL).toLowerCase())
  };
}


/* ==========================================================================
 * 3. UTILITAIRES GENERAUX
 * ========================================================================== */

/**
 * Fuseau horaire a utiliser pour tout horodatage. Prend CONFIG en priorite,
 * sinon celui du projet Apps Script. Evite qu'un projet cree sur un compte
 * dont le fuseau par defaut est reste sur Europe/Madrid date les exports
 * avec un decalage.
 */
function timezone_() {
  if (CONFIG.DEPLOYMENT && CONFIG.DEPLOYMENT.TIMEZONE) {
    return CONFIG.DEPLOYMENT.TIMEZONE;
  }
  return Session.getScriptTimeZone();
}

/**
 * Normalise un libelle pour comparaison : sans accents, majuscules,
 * ponctuation et espaces multiples reduits a un espace simple.
 */
function normalizeLabel_(value) {
  var s = (value === null || value === undefined) ? '' : String(value);
  try {
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  } catch (e) {
    // Runtime sans support de normalize : on continue sans deaccentuation.
  }
  return s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Convertit un index de colonne 1-based en lettre(s) ('A', 'G', 'AB'...). */
function columnLetter_(index) {
  var out = '';
  var n = index;
  while (n > 0) {
    var rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - rest - 1) / 26);
  }
  return out;
}

/** Convertit une lettre de colonne en index 1-based. Retourne 0 si invalide. */
function letterToColumn_(letter) {
  var s = String(letter || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!s) return 0;
  var n = 0;
  for (var i = 0; i < s.length; i++) {
    n = n * 26 + (s.charCodeAt(i) - 64);
  }
  return n;
}

/**
 * Parse une valeur de vente en nombre, en tolerant les formats saisis a la
 * main : '1 234', '1.234', '1 234,5', '-', 'N/A', espaces insecables.
 * Retourne { value, empty, invalid }.
 */
function parseSalesNumber_(value) {
  if (value === null || value === undefined || value === '') {
    return { value: 0, empty: true, invalid: false };
  }
  if (typeof value === 'number') {
    return { value: isNaN(value) ? 0 : value, empty: false, invalid: isNaN(value) };
  }
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return { value: 0, empty: false, invalid: true };
  }
  var s = String(value).trim();
  if (s === '' || s === '-' || s === '\u2014' || /^(N\s*\/?\s*A|NULL|#N\/A|#REF!|#VALUE!)$/i.test(s)) {
    return { value: 0, empty: true, invalid: false };
  }
  s = s.replace(/[\s\u00a0\u202f]/g, '');
  // Virgule decimale francaise : on la distingue du separateur de milliers.
  if (/^[^,]*,\d{1,2}$/.test(s) && !/\.\d/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else {
    s = s.replace(/,/g, '');
  }
  s = s.replace(/[^0-9.\-]/g, '');
  var n = Number(s);
  if (s === '' || isNaN(n)) return { value: 0, empty: false, invalid: true };
  return { value: n, empty: false, invalid: false };
}


/* ==========================================================================
 * 4. MOTEUR DE SEMAINES  -  parsing, index absolu, formatage
 * ========================================================================== */

/**
 * Renvoie le lundi (UTC) de la semaine ISO donnee.
 * La semaine 1 est celle qui contient le 4 janvier.
 */
function isoWeekMonday_(year, week) {
  var jan4 = new Date(Date.UTC(year, 0, 4));
  var dow = jan4.getUTCDay() || 7;                       // 1 = lundi ... 7 = dim
  var week1Monday = jan4.getTime() - (dow - 1) * 86400000;
  return new Date(week1Monday + (week - 1) * 7 * 86400000);
}

/**
 * Index de semaine ABSOLU : nombre de semaines ecoulees depuis l'epoch.
 * Deux semaines consecutives ont toujours des index consecutifs, y compris
 * a la bascule W52/W53 -> W01. C'est la seule unite temporelle manipulee
 * par le moteur d'arbitrage.
 */
function weekAbsIndex_(year, week) {
  return Math.round(isoWeekMonday_(year, week).getTime() / 86400000 / 7);
}

/** Operation inverse : index absolu -> { year, week }. */
function weekFromAbsIndex_(absIndex) {
  var monday = new Date(absIndex * 7 * 86400000);
  return isoWeekOfDate_(monday);
}

/** Semaine ISO d'une date JS. Retourne { year, week }. */
function isoWeekOfDate_(date) {
  var t = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  if (isNaN(t.getTime())) {
    t = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  }
  var dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);                // jeudi de la semaine
  var year = t.getUTCFullYear();
  var jan1 = Date.UTC(year, 0, 1);
  var week = Math.ceil(((t.getTime() - jan1) / 86400000 + 1) / 7);
  return { year: year, week: week };
}

/** Formatage canonique d'une semaine : '2026-W16'. */
function formatWeek_(year, week) {
  return year + '-W' + (week < 10 ? '0' + week : String(week));
}

/** Formatage court : 'W16'. */
function formatWeekShort_(year, week) {
  return 'W' + (week < 10 ? '0' + week : String(week));
}

/**
 * Parseur de semaine tolerant. Accepte :
 *   Date reelle, 16, '16', 'W16', 'w16', 'S16', 'Sem 16', 'Semaine 16',
 *   'Week 16', '2026-W16', '2026W16', 'W16 2026', 'W16-2026', 'S16/2026'.
 *
 * Retourne { ok, year, week, absIndex, hasYear, canonical, raw }
 * ou { ok:false, raw, reason } si la valeur est illisible.
 */
function parseWeek_(rawValue, defaultYear) {
  var raw = (rawValue === null || rawValue === undefined) ? '' : rawValue;

  // Cas 1 : la cellule contient une vraie date -> on en deduit la semaine ISO.
  if (Object.prototype.toString.call(raw) === '[object Date]' && !isNaN(raw.getTime())) {
    var iso = isoWeekOfDate_(raw);
    return {
      ok: true, year: iso.year, week: iso.week, hasYear: true,
      absIndex: weekAbsIndex_(iso.year, iso.week),
      canonical: formatWeek_(iso.year, iso.week),
      raw: Utilities.formatDate(raw, timezone_(), 'yyyy-MM-dd')
    };
  }

  // Cas 2 : nombre nu interprete comme un numero de semaine.
  if (typeof raw === 'number') {
    var wn = Math.round(raw);
    if (wn >= 1 && wn <= 53) {
      return buildWeek_(defaultYear, wn, false, String(raw));
    }
    return { ok: false, raw: String(raw), reason: 'Numero de semaine hors bornes (1-53)' };
  }

  var text = String(raw).trim();
  if (text === '') return { ok: false, raw: '', reason: 'Valeur vide' };

  var normalized = normalizeLabel_(text);           // ex. '2026 W16' -> '2026 W 16'

  // Extraction d'une annee sur 4 chiffres si elle est presente.
  var year = defaultYear;
  var hasYear = false;
  // Le \\b ne suffit pas : dans '2026W16' il n'y a pas de frontiere de mot
  // entre l'annee et la semaine. On borne donc sur 'non-chiffre' explicitement.
  var yearMatch = normalized.match(/(?:^|[^0-9])((?:19|20)\d{2})(?![0-9])/);
  if (yearMatch) {
    year = parseInt(yearMatch[1], 10);
    hasYear = true;
    normalized = normalized.replace(yearMatch[1], ' ');
  }

  // Extraction du numero de semaine, avec ou sans prefixe W / S / SEM / WEEK.
  var weekMatch = normalized.match(/(?:^|\s)(?:W|S|SEM|SEMAINE|WEEK|WK)?\s*0*(\d{1,2})(?:\s|$)/);
  if (!weekMatch) {
    return { ok: false, raw: text, reason: 'Aucun numero de semaine identifiable' };
  }
  var weekNumber = parseInt(weekMatch[1], 10);
  if (weekNumber < 1 || weekNumber > 53) {
    return { ok: false, raw: text, reason: 'Numero de semaine hors bornes (1-53)' };
  }
  return buildWeek_(year, weekNumber, hasYear, text);
}

/** Fabrique l'objet semaine complet a partir d'une annee et d'un numero. */
function buildWeek_(year, week, hasYear, raw) {
  var y = year || new Date().getFullYear();
  return {
    ok: true, year: y, week: week, hasYear: !!hasYear,
    absIndex: weekAbsIndex_(y, week),
    canonical: formatWeek_(y, week),
    raw: raw
  };
}

/** Annee par defaut a utiliser pour les libelles de semaine sans annee. */
function defaultWeekYear_() {
  return CONFIG.DEFAULT_WEEK_YEAR || new Date().getFullYear();
}

/**
 * Repare la monotonie d'une suite ordonnee de semaines lues dans les
 * en-tetes. Quand les libelles ne portent pas d'annee (W50, W51, W52, W01,
 * W02...), le passage a l'annee suivante est invisible : on le detecte par
 * la rupture de croissance et on incremente l'annee.
 *
 * Applique uniquement aux semaines dont l'annee a ete inferee (hasYear=false).
 */
function repairMonotonicWeeks_(weeks) {
  var yearShift = 0;
  for (var i = 1; i < weeks.length; i++) {
    var prev = weeks[i - 1];
    var cur = weeks[i];
    if (!prev || !cur || !prev.ok || !cur.ok) continue;
    if (cur.hasYear) { yearShift = 0; continue; }
    if (yearShift) {
      cur.year += yearShift;
      cur.absIndex = weekAbsIndex_(cur.year, cur.week);
      cur.canonical = formatWeek_(cur.year, cur.week);
    }
    if (cur.absIndex <= prev.absIndex) {
      yearShift += 1;
      cur.year += 1;
      cur.absIndex = weekAbsIndex_(cur.year, cur.week);
      cur.canonical = formatWeek_(cur.year, cur.week);
      cur.yearInferred = true;
    }
  }
  return weeks;
}

/** Semaine de reference "aujourd'hui" (ou override de rejeu). */
function currentWeek_() {
  if (CONFIG.CURRENT_WEEK_OVERRIDE) {
    var forced = parseWeek_(CONFIG.CURRENT_WEEK_OVERRIDE, defaultWeekYear_());
    if (forced.ok) return forced;
  }
  var iso = isoWeekOfDate_(new Date());
  return buildWeek_(iso.year, iso.week, true, formatWeek_(iso.year, iso.week));
}


/* ==========================================================================
 * 5. ACCES AU CLASSEUR ET RESOLUTION DES COLONNES
 * ========================================================================== */

/** Ouvre le classeur configure (ou celui auquel le script est lie). */
function openSpreadsheet_() {
  if (CONFIG.SPREADSHEET_ID) {
    try {
      return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    } catch (e) {
      var runningAs = '';
      try { runningAs = Session.getEffectiveUser().getEmail() || ''; } catch (ignored) {}
      throw new Error(
        'Impossible d\'ouvrir le classeur ' + CONFIG.SPREADSHEET_ID + '. ' +
        'Le script s\'execute sous ' + (runningAs || 'un compte inconnu') +
        (CONFIG.DEPLOYMENT.OWNER_EMAIL
          ? ' alors que le compte attendu est ' + CONFIG.DEPLOYMENT.OWNER_EMAIL
          : '') + '. Trois causes possibles : le fichier n\'est pas partage ' +
        'avec ce compte, l\'ID de CONFIG.SPREADSHEET_ID est errone, ou le ' +
        'fichier se trouve sur un Drive partage auquel ce compte n\'a pas ' +
        'ete ajoute. Detail Google : ' + e.message);
    }
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('Aucun classeur actif et CONFIG.SPREADSHEET_ID est vide. ' +
                    'Renseigne CONFIG.SPREADSHEET_ID.');
  }
  return active;
}

/** Selectionne l'onglet cible selon CONFIG (nom, puis gid, puis 1er visible). */
function resolveSheet_(spreadsheet) {
  var sheets = spreadsheet.getSheets();

  if (CONFIG.SHEET_NAME) {
    var wanted = normalizeLabel_(CONFIG.SHEET_NAME);
    for (var i = 0; i < sheets.length; i++) {
      if (normalizeLabel_(sheets[i].getName()) === wanted) return sheets[i];
    }
    throw new Error('Onglet "' + CONFIG.SHEET_NAME + '" introuvable. Onglets ' +
                    'disponibles : ' + sheets.map(function (s) { return s.getName(); }).join(', '));
  }

  if (CONFIG.SHEET_GID) {
    for (var j = 0; j < sheets.length; j++) {
      if (sheets[j].getSheetId() === CONFIG.SHEET_GID) return sheets[j];
    }
    // Le gid a pu changer (onglet recree) : on retombe sur le premier visible
    // plutot que d'echouer, en le signalant via un avertissement plus haut.
  }

  for (var k = 0; k < sheets.length; k++) {
    if (!sheets[k].isSheetHidden()) return sheets[k];
  }
  return sheets[0];
}

/**
 * Detecte la ligne d'en-tete : parmi les premieres lignes, celle qui compte
 * le plus de cellules texte non vides et distinctes.
 */
function detectHeaderRow_(values) {
  if (CONFIG.HEADER_ROW) return CONFIG.HEADER_ROW;
  var limit = Math.min(CONFIG.MAX_HEADER_SCAN_ROWS, values.length);
  var bestRow = 1;
  var bestScore = -1;
  for (var r = 0; r < limit; r++) {
    var seen = {};
    var score = 0;
    for (var c = 0; c < values[r].length; c++) {
      var v = values[r][c];
      if (v === '' || v === null || v === undefined) continue;
      if (typeof v === 'number') { score += 0.5; continue; }
      var key = normalizeLabel_(v);
      if (!key || seen[key]) continue;
      seen[key] = true;
      score += 1;
    }
    if (score > bestScore) { bestScore = score; bestRow = r + 1; }
  }
  return bestRow;
}

/**
 * Resout les colonnes metier a partir des en-tetes.
 * Strategie, dans l'ordre : egalite stricte sur libelle normalise, puis
 * inclusion, puis lettre de repli configuree.
 * Retourne { map, diagnostics } ; leve une erreur explicite si une colonne
 * obligatoire reste introuvable.
 */
function resolveColumns_(headers) {
  var normalizedHeaders = headers.map(normalizeLabel_);
  var map = {};
  var diagnostics = [];
  var used = {};

  Object.keys(CONFIG.COLUMNS).forEach(function (field) {
    var spec = CONFIG.COLUMNS[field];
    var found = 0;
    var how = '';

    // 1. Correspondance exacte sur un alias.
    for (var a = 0; a < spec.aliases.length && !found; a++) {
      var alias = normalizeLabel_(spec.aliases[a]);
      for (var i = 0; i < normalizedHeaders.length; i++) {
        if (normalizedHeaders[i] && normalizedHeaders[i] === alias && !used[i + 1]) {
          found = i + 1; how = 'libelle exact "' + headers[i] + '"'; break;
        }
      }
    }

    // 2. Correspondance par inclusion (en-tete contenant l'alias ou l'inverse).
    for (var b = 0; b < spec.aliases.length && !found; b++) {
      var al = normalizeLabel_(spec.aliases[b]);
      if (al.length < 3) continue;
      for (var j = 0; j < normalizedHeaders.length; j++) {
        var h = normalizedHeaders[j];
        if (!h || used[j + 1]) continue;
        // L'inclusion inverse (alias contenant l'en-tete) n'est acceptee qu'a
        // partir de 4 caracteres : sinon un en-tete 'E' matcherait 'REF'.
        if (h.indexOf(al) !== -1 || (h.length >= 4 && al.indexOf(h) !== -1)) {
          found = j + 1; how = 'inclusion sur "' + headers[j] + '"'; break;
        }
      }
    }

    // 3. Lettre de repli.
    if (!found && spec.fallback) {
      var fb = letterToColumn_(spec.fallback);
      if (fb > 0 && fb <= headers.length) {
        found = fb;
        how = 'repli sur la colonne ' + spec.fallback + ' (en-tete "' +
              (headers[fb - 1] || '(vide)') + '")';
      }
    }

    if (found) {
      map[field] = found;
      used[found] = true;
      diagnostics.push({
        field: field, label: spec.label, column: columnLetter_(found),
        header: headers[found - 1], method: how, ok: true
      });
    } else {
      diagnostics.push({
        field: field, label: spec.label, column: '', header: '',
        method: 'introuvable', ok: false, required: !!spec.required
      });
      if (spec.required) {
        throw new Error(
          'Colonne obligatoire introuvable : "' + spec.label + '". Aucun des ' +
          'libelles attendus (' + spec.aliases.join(', ') + ') n\'a ete trouve ' +
          'dans la ligne d\'en-tete, et aucune colonne de repli n\'est ' +
          'configuree. En-tetes lus : ' +
          headers.filter(String).join(' | ') + '. ' +
          'Corrige l\'en-tete du fichier ou ajoute un alias dans ' +
          'CONFIG.COLUMNS.' + field + '.aliases.');
      }
    }
  });

  return { map: map, diagnostics: diagnostics };
}

/**
 * Detecte les colonnes de ventes hebdomadaires : toute colonne dont
 * l'en-tete se parse comme une semaine, hors colonnes metier deja resolues
 * et hors blacklist (Total, Cumul, ...).
 * Retourne un tableau ordonne de { column, letter, header, week }.
 */
function detectWeekColumns_(headers, businessMap) {
  var taken = {};
  Object.keys(businessMap).forEach(function (f) { taken[businessMap[f]] = true; });

  var defaultYear = defaultWeekYear_();
  var candidates = [];

  for (var i = 0; i < headers.length; i++) {
    var colIndex = i + 1;
    if (taken[colIndex]) continue;
    var header = headers[i];
    if (header === '' || header === null || header === undefined) continue;

    var normalized = normalizeLabel_(header);
    var blacklisted = CONFIG.WEEK_COLUMN_BLACKLIST.some(function (word) {
      return normalized.indexOf(normalizeLabel_(word)) !== -1;
    });
    if (blacklisted) continue;

    // Un en-tete de semaine doit contenir un chiffre. Cela ecarte les
    // colonnes texte du type "Semaine d'entree en stock".
    if (!/\d/.test(normalized)) continue;

    var parsed = parseWeek_(header, defaultYear);
    if (!parsed.ok) continue;

    candidates.push({
      column: colIndex,
      letter: columnLetter_(colIndex),
      header: String(header),
      week: parsed
    });
  }

  // Reparation de la bascule d'annee sur la suite ordonnee de gauche a droite.
  repairMonotonicWeeks_(candidates.map(function (c) { return c.week; }));

  return candidates;
}


/* ==========================================================================
 * 6. LECTURE ET NORMALISATION DES DONNEES
 * ========================================================================== */

/**
 * Lit l'onglet cible et renvoie une structure normalisee, independante de
 * la disposition physique du fichier.
 */
function readTracker_() {
  var spreadsheet = openSpreadsheet_();
  var sheet = resolveSheet_(spreadsheet);
  var warnings = [];

  if (CONFIG.SHEET_GID && sheet.getSheetId() !== CONFIG.SHEET_GID && !CONFIG.SHEET_NAME) {
    warnings.push('Aucun onglet ne porte le gid ' + CONFIG.SHEET_GID +
                  '. Analyse effectuee sur l\'onglet "' + sheet.getName() + '".');
  }

  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) {
    throw new Error('L\'onglet "' + sheet.getName() + '" est vide.');
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var displayValues = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();

  var headerRow = detectHeaderRow_(values);
  var firstDataRow = CONFIG.FIRST_DATA_ROW || (headerRow + 1);
  var headers = values[headerRow - 1].map(function (h, i) {
    // Un en-tete peut etre une date reelle (colonne de semaine formatee) :
    // on garde alors l'affichage plutot que l'objet Date.
    if (Object.prototype.toString.call(h) === '[object Date]') {
      return displayValues[headerRow - 1][i];
    }
    return h;
  });

  var resolved = resolveColumns_(headers);
  var weekColumns = detectWeekColumns_(headers, resolved.map);

  if (!weekColumns.length) {
    throw new Error(
      'Aucune colonne de ventes hebdomadaires detectee dans la ligne ' +
      headerRow + '. Les en-tetes doivent contenir un numero de semaine ' +
      '(W16, S16, Semaine 16, 2026-W16...). En-tetes lus : ' +
      headers.filter(String).join(' | '));
  }

  var rows = [];
  var seenSku = {};

  for (var r = firstDataRow - 1; r < values.length; r++) {
    var raw = values[r];
    var rawDisplay = displayValues[r];

    var skuValue = raw[resolved.map.sku - 1];
    var sku = (skuValue === null || skuValue === undefined) ? '' : String(skuValue).trim();
    if (Object.prototype.toString.call(skuValue) === '[object Date]') {
      sku = rawDisplay[resolved.map.sku - 1];
    }
    if (typeof skuValue === 'number') sku = rawDisplay[resolved.map.sku - 1] || String(skuValue);
    if (!sku) continue;                                  // ligne vide ignoree

    var entryRaw = raw[resolved.map.entryWeek - 1];
    if (entryRaw === '' && rawDisplay[resolved.map.entryWeek - 1]) {
      entryRaw = rawDisplay[resolved.map.entryWeek - 1];
    }
    var entryWeek = parseWeek_(entryRaw, defaultWeekYear_());

    var record = {
      rowNumber: r + 1,
      sku: sku,
      productName: pick_(raw, rawDisplay, resolved.map.productName),
      category: pick_(raw, rawDisplay, resolved.map.category),
      supplier: pick_(raw, rawDisplay, resolved.map.supplier),
      store: pick_(raw, rawDisplay, resolved.map.store),
      entryWeekRaw: rawDisplay[resolved.map.entryWeek - 1] ||
                    (entryRaw === '' ? '' : String(entryRaw)),
      entryWeek: entryWeek,
      duplicate: false,
      invalidCells: [],
      weeklySales: {}
    };

    weekColumns.forEach(function (wc) {
      var parsedNumber = parseSalesNumber_(raw[wc.column - 1]);
      if (parsedNumber.invalid) {
        record.invalidCells.push(wc.letter + record.rowNumber + ' ("' +
                                 rawDisplay[wc.column - 1] + '")');
      }
      record.weeklySales[wc.week.absIndex] = {
        value: parsedNumber.value,
        empty: parsedNumber.empty,
        invalid: parsedNumber.invalid
      };
    });

    var key = normalizeLabel_(sku);
    if (seenSku[key]) {
      record.duplicate = true;
      seenSku[key].duplicate = true;
    } else {
      seenSku[key] = record;
    }

    rows.push(record);
  }

  return {
    spreadsheetName: spreadsheet.getName(),
    spreadsheetUrl: spreadsheet.getUrl(),
    sheetName: sheet.getName(),
    sheetGid: sheet.getSheetId(),
    headerRow: headerRow,
    firstDataRow: firstDataRow,
    headers: headers,
    columnDiagnostics: resolved.diagnostics,
    columnMap: resolved.map,
    weekColumns: weekColumns,
    rows: rows,
    warnings: warnings
  };
}

/** Lit une cellule optionnelle (colonne absente = chaine vide). */
function pick_(rawRow, displayRow, columnIndex) {
  if (!columnIndex) return '';
  var v = rawRow[columnIndex - 1];
  if (Object.prototype.toString.call(v) === '[object Date]') return displayRow[columnIndex - 1];
  return (v === null || v === undefined) ? '' : String(v).trim();
}


/* ==========================================================================
 * 7. MOTEUR D'ARBITRAGE
 * ========================================================================== */

var STATUS = {
  PENDING: 'PENDING',            // cycle en cours, verdict non rendu
  EXTENDED: 'EXTENDED',          // rallonge accordee, en cours ou a arbitrer
  KEPT: 'KEPT',                  // produit maintenu
  DISCONTINUED: 'DISCONTINUED',  // produit a delister
  ERROR: 'ERROR'                 // semaine d'entree illisible
};

/**
 * Arbitre une ligne. Toute la logique est en index de semaines absolus.
 */
function evaluateRecord_(record, weekColumns, currentAbsIndex) {
  var lastClosedIndex = CONFIG.ONLY_CLOSED_WEEKS ? currentAbsIndex - 1 : currentAbsIndex;

  if (!record.entryWeek.ok) {
    return {
      status: STATUS.ERROR,
      reason: 'Semaine d\'entree en stock illisible : "' +
              (record.entryWeekRaw || '(vide)') + '" (' +
              (record.entryWeek.reason || 'format non reconnu') + ')',
      salesInitial: 0, salesTotal: 0, weeksRemaining: null,
      cycleStart: '', cycleEnd: '', extensionEnd: '',
      missingWeeks: [], detail: []
    };
  }

  var startIndex = record.entryWeek.absIndex + (CONFIG.COUNT_ENTRY_WEEK ? 0 : 1);
  var initialEndIndex = startIndex + CONFIG.EVALUATION_WEEKS - 1;
  var extensionEndIndex = initialEndIndex + CONFIG.EXTENSION_WEEKS;

  var initial = sumWindow_(record, startIndex, initialEndIndex);
  var total = sumWindow_(record, startIndex, extensionEndIndex);

  var result = {
    salesInitial: initial.sum,
    salesTotal: total.sum,
    missingWeeks: initial.missing,
    missingWeeksExtension: total.missing,
    detail: total.detail,
    cycleStart: labelOfIndex_(startIndex),
    cycleEnd: labelOfIndex_(initialEndIndex),
    extensionEnd: labelOfIndex_(extensionEndIndex),
    weeksRemaining: null
  };

  // Phase 1 : fenetre initiale non encore cloturee.
  if (lastClosedIndex < initialEndIndex) {
    result.status = STATUS.PENDING;
    result.weeksRemaining = initialEndIndex - lastClosedIndex;
    result.reason = 'Cycle initial en cours. Verdict a l\'issue de ' +
                    result.cycleEnd + ' (' + result.weeksRemaining +
                    ' semaine(s) restante(s)). Cumul provisoire : ' +
                    initial.sum + '.';
    return result;
  }

  // Phase 2 : arbitrage de la fenetre initiale.
  if (initial.sum < CONFIG.THRESHOLD_DISCONTINUE) {
    result.status = STATUS.DISCONTINUED;
    result.decidedAt = result.cycleEnd;
    result.reason = initial.sum + ' vente(s) sur ' + CONFIG.EVALUATION_WEEKS +
                    ' semaines (' + result.cycleStart + ' a ' + result.cycleEnd +
                    '), sous le seuil de ' + CONFIG.THRESHOLD_DISCONTINUE +
                    '. Produit non pertinent, a delister.';
    return result;
  }

  if (initial.sum >= CONFIG.THRESHOLD_KEEP) {
    result.status = STATUS.KEPT;
    result.decidedAt = result.cycleEnd;
    result.reason = initial.sum + ' vente(s) sur ' + CONFIG.EVALUATION_WEEKS +
                    ' semaines, seuil de ' + CONFIG.THRESHOLD_KEEP +
                    ' atteint. Produit maintenu.';
    return result;
  }

  // Phase 3 : rallonge accordee. Reevaluation sur le cumul total.
  if (lastClosedIndex < extensionEndIndex) {
    result.status = STATUS.EXTENDED;
    result.weeksRemaining = extensionEndIndex - lastClosedIndex;
    result.deadlineWeek = result.extensionEnd;
    result.salesNeeded = Math.max(0, CONFIG.THRESHOLD_KEEP - total.sum);
    result.reason = initial.sum + ' vente(s) sur la fenetre initiale (entre ' +
                    CONFIG.THRESHOLD_DISCONTINUE + ' et ' + CONFIG.THRESHOLD_KEEP +
                    '). Rallonge de ' + CONFIG.EXTENSION_WEEKS +
                    ' semaines jusqu\'a ' + result.extensionEnd + '. Cumul ' +
                    'actuel ' + total.sum + ', il manque ' + result.salesNeeded +
                    ' vente(s).';
    return result;
  }

  result.decidedAt = result.extensionEnd;
  if (total.sum >= CONFIG.THRESHOLD_KEEP) {
    result.status = STATUS.KEPT;
    result.reason = 'Rallonge concluante : ' + total.sum + ' vente(s) cumulees sur ' +
                    (CONFIG.EVALUATION_WEEKS + CONFIG.EXTENSION_WEEKS) +
                    ' semaines (' + result.cycleStart + ' a ' + result.extensionEnd +
                    '), seuil de ' + CONFIG.THRESHOLD_KEEP + ' atteint. Produit maintenu.';
  } else {
    result.status = STATUS.DISCONTINUED;
    result.reason = 'Rallonge non concluante : ' + total.sum + ' vente(s) cumulees sur ' +
                    (CONFIG.EVALUATION_WEEKS + CONFIG.EXTENSION_WEEKS) +
                    ' semaines, seuil de ' + CONFIG.THRESHOLD_KEEP +
                    ' non atteint. Bascule en delistage.';
  }
  return result;
}

/**
 * Somme les ventes sur une fenetre de semaines [fromIndex, toIndex].
 * Signale les semaines de la fenetre absentes du fichier : sans elles, le
 * cumul est structurellement sous-estime et le verdict n'est pas fiable.
 */
function sumWindow_(record, fromIndex, toIndex) {
  var sum = 0;
  var missing = [];
  var detail = [];
  for (var idx = fromIndex; idx <= toIndex; idx++) {
    var cell = record.weeklySales[idx];
    var label = labelOfIndex_(idx);
    if (cell === undefined) {
      missing.push(label);
      detail.push({ week: label, value: null, missing: true });
      continue;
    }
    sum += cell.value;
    detail.push({ week: label, value: cell.value, missing: false, empty: cell.empty });
  }
  return { sum: sum, missing: missing, detail: detail };
}

/** Libelle canonique d'un index de semaine absolu. */
function labelOfIndex_(absIndex) {
  var w = weekFromAbsIndex_(absIndex);
  return formatWeek_(w.year, w.week);
}


/* ==========================================================================
 * 8. API EXPOSEE A L'INTERFACE (google.script.run)
 * ========================================================================== */

/**
 * Analyse complete du tracker : lecture, arbitrage, synthese.
 * C'est l'appel principal de l'interface.
 */
function getAnalysis() {
  try {
    var data = readTracker_();
    var current = currentWeek_();
    var currentIndex = current.absIndex;

    var results = data.rows.map(function (record) {
      var verdict = evaluateRecord_(record, data.weekColumns, currentIndex);
      return {
        rowNumber: record.rowNumber,
        sku: record.sku,
        productName: record.productName,
        category: record.category,
        supplier: record.supplier,
        store: record.store,
        entryWeekRaw: record.entryWeekRaw,
        entryWeek: record.entryWeek.ok ? record.entryWeek.canonical : '',
        duplicate: record.duplicate,
        invalidCells: record.invalidCells,
        status: verdict.status,
        reason: verdict.reason,
        salesInitial: verdict.salesInitial,
        salesTotal: verdict.salesTotal,
        salesNeeded: verdict.salesNeeded || 0,
        weeksRemaining: verdict.weeksRemaining,
        cycleStart: verdict.cycleStart,
        cycleEnd: verdict.cycleEnd,
        extensionEnd: verdict.extensionEnd,
        deadlineWeek: verdict.deadlineWeek || '',
        decidedAt: verdict.decidedAt || '',
        missingWeeks: verdict.missingWeeks,
        detail: verdict.detail
      };
    });

    var summary = {
      total: results.length,
      discontinued: 0, extended: 0, kept: 0, pending: 0, error: 0,
      duplicates: 0, withMissingWeeks: 0, withInvalidCells: 0
    };
    results.forEach(function (r) {
      if (r.status === STATUS.DISCONTINUED) summary.discontinued++;
      else if (r.status === STATUS.EXTENDED) summary.extended++;
      else if (r.status === STATUS.KEPT) summary.kept++;
      else if (r.status === STATUS.PENDING) summary.pending++;
      else summary.error++;
      if (r.duplicate) summary.duplicates++;
      if (r.missingWeeks && r.missingWeeks.length) summary.withMissingWeeks++;
      if (r.invalidCells && r.invalidCells.length) summary.withInvalidCells++;
    });

    return {
      ok: true,
      generatedAt: Utilities.formatDate(new Date(), timezone_(),
                                        'dd/MM/yyyy HH:mm'),
      currentWeek: current.canonical,
      lastClosedWeek: labelOfIndex_(CONFIG.ONLY_CLOSED_WEEKS ? currentIndex - 1 : currentIndex),
      config: {
        evaluationWeeks: CONFIG.EVALUATION_WEEKS,
        extensionWeeks: CONFIG.EXTENSION_WEEKS,
        thresholdDiscontinue: CONFIG.THRESHOLD_DISCONTINUE,
        thresholdKeep: CONFIG.THRESHOLD_KEEP,
        countEntryWeek: CONFIG.COUNT_ENTRY_WEEK,
        onlyClosedWeeks: CONFIG.ONLY_CLOSED_WEEKS
      },
      source: {
        spreadsheetName: data.spreadsheetName,
        spreadsheetUrl: data.spreadsheetUrl,
        sheetName: data.sheetName,
        sheetGid: data.sheetGid,
        headerRow: data.headerRow,
        firstDataRow: data.firstDataRow
      },
      columnDiagnostics: data.columnDiagnostics,
      weekColumns: data.weekColumns.map(function (w) {
        return { letter: w.letter, header: w.header, week: w.week.canonical,
                 yearInferred: !w.week.hasYear };
      }),
      warnings: data.warnings,
      rows: results,
      summary: summary
    };
  } catch (e) {
    return { ok: false, error: e.message, stack: e.stack ? String(e.stack) : '' };
  }
}

/**
 * Cartographie structurelle du classeur, onglet par onglet et colonne par
 * colonne. Sert l'onglet "Structure" de l'interface et repond au besoin
 * d'analyse point par point du fichier.
 */
function getStructure() {
  try {
    var spreadsheet = openSpreadsheet_();
    var targetSheet = null;
    try { targetSheet = resolveSheet_(spreadsheet); } catch (e) { /* non bloquant */ }

    var sheets = spreadsheet.getSheets().filter(function (s) { return !s.isSheetHidden(); });
    var report = sheets.map(function (sheet) {
      var lastRow = sheet.getLastRow();
      var lastCol = sheet.getLastColumn();
      if (lastRow === 0 || lastCol === 0) {
        return { name: sheet.getName(), gid: sheet.getSheetId(), empty: true,
                 rows: 0, columns: 0, headerRow: 0, columnsDetail: [] };
      }

      var sampleRows = Math.min(lastRow, 60);
      var range = sheet.getRange(1, 1, sampleRows, lastCol);
      var values = range.getValues();
      var display = range.getDisplayValues();
      var formulas = range.getFormulas();
      var validations = range.getDataValidations();

      var headerRow = detectHeaderRow_(values);
      var headers = values[headerRow - 1];
      var defaultYear = defaultWeekYear_();

      var columnsDetail = [];
      for (var c = 0; c < lastCol; c++) {
        var rawHeader = headers[c];
        if (Object.prototype.toString.call(rawHeader) === '[object Date]') {
          rawHeader = display[headerRow - 1][c];
        }
        var samples = [];
        var hasFormula = false;
        var hasValidation = false;
        var typeCount = { number: 0, date: 0, text: 0, boolean: 0, empty: 0 };

        for (var r = headerRow; r < sampleRows; r++) {
          var v = values[r][c];
          if (formulas[r][c]) hasFormula = true;
          if (validations[r] && validations[r][c]) hasValidation = true;
          if (v === '' || v === null || v === undefined) { typeCount.empty++; continue; }
          if (typeof v === 'number') typeCount.number++;
          else if (typeof v === 'boolean') typeCount.boolean++;
          else if (Object.prototype.toString.call(v) === '[object Date]') typeCount.date++;
          else typeCount.text++;
          if (samples.length < 3 && display[r][c]) samples.push(display[r][c]);
        }

        var dominant = 'vide';
        var best = 0;
        ['number', 'date', 'text', 'boolean'].forEach(function (t) {
          if (typeCount[t] > best) { best = typeCount[t]; dominant = t; }
        });
        var typeLabel = { number: 'numerique', date: 'date', text: 'texte',
                          boolean: 'booleen', vide: 'vide' }[dominant];

        var weekParse = (rawHeader !== '' && /\d/.test(normalizeLabel_(rawHeader)))
          ? parseWeek_(rawHeader, defaultYear) : { ok: false };

        columnsDetail.push({
          letter: columnLetter_(c + 1),
          rawHeader: rawHeader === '' || rawHeader === null || rawHeader === undefined
            ? '(vide)' : String(rawHeader),
          normalizedHeader: normalizeLabel_(rawHeader) || '(vide)',
          type: typeLabel,
          samples: samples,
          hasFormula: hasFormula,
          hasValidation: hasValidation,
          looksLikeWeek: !!weekParse.ok,
          parsedWeek: weekParse.ok ? weekParse.canonical : ''
        });
      }

      return {
        name: sheet.getName(),
        gid: sheet.getSheetId(),
        isTarget: targetSheet ? sheet.getSheetId() === targetSheet.getSheetId() : false,
        empty: false,
        rows: lastRow,
        columns: lastCol,
        headerRow: headerRow,
        frozenRows: sheet.getFrozenRows(),
        frozenColumns: sheet.getFrozenColumns(),
        columnsDetail: columnsDetail
      };
    });

    return {
      ok: true,
      spreadsheetName: spreadsheet.getName(),
      spreadsheetUrl: spreadsheet.getUrl(),
      sheetCount: report.length,
      sheets: report
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/**
 * Export CSV des SKU a delister. Colonnes strictes : SKU, STATUS.
 * Dedoublonne sur le SKU.
 */
function buildDiscontinuedCsv() {
  var analysis = getAnalysis();
  if (!analysis.ok) return { ok: false, error: analysis.error };

  var seen = {};
  var lines = ['SKU,STATUS'];
  analysis.rows.forEach(function (r) {
    if (r.status !== STATUS.DISCONTINUED) return;
    var key = normalizeLabel_(r.sku);
    if (seen[key]) return;
    seen[key] = true;
    lines.push(csvCell_(r.sku) + ',discontinued');
  });

  return {
    ok: true,
    filename: 'glovo_discontinued_' + analysis.currentWeek + '.csv',
    rowCount: lines.length - 1,
    content: lines.join('\r\n')
  };
}

/**
 * Export CSV de suivi des rallonges en cours. Colonnes : SKU, STATUS,
 * DEADLINE_WEEK, SALES_TO_DATE, SALES_NEEDED.
 */
function buildExtendedCsv() {
  var analysis = getAnalysis();
  if (!analysis.ok) return { ok: false, error: analysis.error };

  var seen = {};
  var lines = ['SKU,STATUS,DEADLINE_WEEK,SALES_TO_DATE,SALES_NEEDED'];
  analysis.rows.forEach(function (r) {
    if (r.status !== STATUS.EXTENDED) return;
    var key = normalizeLabel_(r.sku);
    if (seen[key]) return;
    seen[key] = true;
    lines.push([
      csvCell_(r.sku), 'extended', csvCell_(r.extensionEnd),
      r.salesTotal, r.salesNeeded
    ].join(','));
  });

  return {
    ok: true,
    filename: 'glovo_extended_' + analysis.currentWeek + '.csv',
    rowCount: lines.length - 1,
    content: lines.join('\r\n')
  };
}

/** Export CSV complet, tous statuts, pour archivage et controle. */
function buildFullCsv() {
  var analysis = getAnalysis();
  if (!analysis.ok) return { ok: false, error: analysis.error };

  var header = ['SKU', 'PRODUCT_NAME', 'ENTRY_WEEK', 'CYCLE_START', 'CYCLE_END',
                'EXTENSION_END', 'SALES_INITIAL', 'SALES_TOTAL', 'STATUS',
                'WEEKS_REMAINING', 'MISSING_WEEKS', 'REASON'];
  var lines = [header.join(',')];

  analysis.rows.forEach(function (r) {
    lines.push([
      csvCell_(r.sku), csvCell_(r.productName), csvCell_(r.entryWeek),
      csvCell_(r.cycleStart), csvCell_(r.cycleEnd), csvCell_(r.extensionEnd),
      r.salesInitial, r.salesTotal, csvCell_(r.status.toLowerCase()),
      r.weeksRemaining === null ? '' : r.weeksRemaining,
      csvCell_((r.missingWeeks || []).join(' ')),
      csvCell_(r.reason)
    ].join(','));
  });

  return {
    ok: true,
    filename: 'glovo_new_product_arbitrage_' + analysis.currentWeek + '.csv',
    rowCount: lines.length - 1,
    content: lines.join('\r\n')
  };
}

/** Echappement CSV (RFC 4180). */
function csvCell_(value) {
  var s = (value === null || value === undefined) ? '' : String(value);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}


/* ==========================================================================
 * 9. TESTS ET DIAGNOSTIC  -  a executer depuis l'editeur Apps Script
 * ========================================================================== */

/**
 * Verifie le moteur de semaines sans toucher au fichier source.
 * Executer depuis l'editeur, puis consulter les logs (Ctrl+Entree).
 */
function testWeekEngine() {
  var checks = [
    ['W16', 16], ['w16', 16], ['S16', 16], ['Sem 16', 16], ['Semaine 16', 16],
    ['Week 16', 16], ['2026-W16', 16], ['2026W16', 16], ['W16 2026', 16],
    ['W16-2026', 16], ['16', 16], ['S01', 1], ['W53', 53]
  ];
  checks.forEach(function (c) {
    var p = parseWeek_(c[0], 2026);
    Logger.log('%s -> %s (attendu semaine %s) %s',
      c[0], p.ok ? p.canonical : 'ECHEC: ' + p.reason, c[1],
      (p.ok && p.week === c[1]) ? 'OK' : 'KO');
  });

  // Continuite a la bascule d'annee : W52 2025 et W01 2026 doivent etre voisines.
  var a = weekAbsIndex_(2025, 52);
  var b = weekAbsIndex_(2026, 1);
  Logger.log('Continuite 2025-W52 -> 2026-W01 : ecart = %s (attendu 1) %s',
             b - a, (b - a === 1) ? 'OK' : 'KO');

  // Aller-retour index absolu.
  var back = weekFromAbsIndex_(weekAbsIndex_(2026, 35));
  Logger.log('Aller-retour 2026-W35 -> %s %s', formatWeek_(back.year, back.week),
             (back.year === 2026 && back.week === 35) ? 'OK' : 'KO');
}

/** Affiche la resolution des colonnes et les semaines detectees. */
function testColumnResolution() {
  var data = readTracker_();
  Logger.log('Classeur : %s', data.spreadsheetName);
  Logger.log('Onglet : %s (gid %s), en-tete ligne %s, donnees a partir de la ligne %s',
             data.sheetName, data.sheetGid, data.headerRow, data.firstDataRow);
  data.columnDiagnostics.forEach(function (d) {
    Logger.log('  %s -> %s [%s]', d.label, d.column || 'INTROUVABLE', d.method);
  });
  Logger.log('Semaines de ventes detectees (%s) :', data.weekColumns.length);
  data.weekColumns.forEach(function (w) {
    Logger.log('  %s "%s" -> %s', w.letter, w.header, w.week.canonical);
  });
  Logger.log('Lignes SKU lues : %s', data.rows.length);
}

/** Execute l'arbitrage complet et logue la synthese. */
function testArbitrage() {
  var a = getAnalysis();
  if (!a.ok) { Logger.log('ERREUR : %s', a.error); return; }
  Logger.log('Semaine courante %s, derniere semaine cloturee %s',
             a.currentWeek, a.lastClosedWeek);
  Logger.log('Synthese : %s SKU | maintenus %s | rallonge %s | a delister %s | en cours %s | erreurs %s',
             a.summary.total, a.summary.kept, a.summary.extended,
             a.summary.discontinued, a.summary.pending, a.summary.error);
  a.rows.slice(0, 15).forEach(function (r) {
    Logger.log('  %s | %s | entree %s | initial %s | total %s | %s',
               r.sku, r.status, r.entryWeek, r.salesInitial, r.salesTotal, r.reason);
  });
}

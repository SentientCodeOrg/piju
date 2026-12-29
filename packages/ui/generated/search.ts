/** Generated from App\Services\SearchChrome by php scripts/build-shared-ui.php. */
import type { SearchChromeBundle } from '../components/app/search/searchSpec';

export const searchChrome: Record<string, SearchChromeBundle> = {
    "en": {
        "labels": {
            "searchFilters": "Narrow the search",
            "searchKindTasks": "Tasks",
            "searchKindNotes": "Notes",
            "searchKindFiles": "Files",
            "searchKindOffPerson": "A note and a file have no assignee — clear the person to search them",
            "anyAssignee": "Anyone",
            "searchPickMe": "Me",
            "searchPickUnassigned": "Nobody",
            "searchPickNoPeople": "No colleagues to choose from — the spaces you can see have no other members.",
            "space": "Space",
            "anySpace": "Any space",
            "searchPickNoSpaces": "No spaces to choose from.",
            "searchPickFilter": "Type to narrow this list…",
            "searchPrompt": "Search spaces, tasks, notes and files…",
            "noResults": "Nothing matches “:term”.",
            "noResultsNarrowed": "Nothing matches “:term” with these filters.",
            "noResultsTrash": "It may have been deleted — look in the bin",
            "resultsCapped": "showing the first :limit",
            "searchAdvanced": "Advanced search",
            "searchAdvancedHint": "Filter by space, assignee, priority, dates and more",
            "search": "Search",
            "searchPlaceholder": "Search spaces, tasks, notes and files…",
            "assignee": "Assignee",
            "close": "Close",
            "paletteGoTo": "Go to",
            "paletteDo": "Do",
            "paletteNewTask": "New task",
            "paletteNewNote": "New note",
            "paletteHome": "Home",
            "paletteMine": "My tasks",
            "palettePlan": "Plan",
            "paletteHeld": "Snoozed & someday",
            "paletteSettings": "Settings",
            "paletteTheme": "Switch theme"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "it": {
        "labels": {
            "searchFilters": "Restringi la ricerca",
            "searchKindTasks": "Task",
            "searchKindNotes": "Note",
            "searchKindFiles": "File",
            "searchKindOffPerson": "Note e file non hanno un assegnatario: togli la persona per cercarli",
            "anyAssignee": "Chiunque",
            "searchPickMe": "Io",
            "searchPickUnassigned": "Nessuno",
            "searchPickNoPeople": "Nessun collega fra cui scegliere: gli spazi che vedi non hanno altri membri.",
            "space": "Spazio",
            "anySpace": "Qualsiasi spazio",
            "searchPickNoSpaces": "Nessuno spazio fra cui scegliere.",
            "searchPickFilter": "Scrivi per restringere l'elenco…",
            "searchPrompt": "Cerca spazi, attività, note e file…",
            "noResults": "Nessun risultato per «:term».",
            "noResultsNarrowed": "Nessun risultato per «:term» con questi filtri.",
            "noResultsTrash": "Potrebbe essere stato eliminato: cerca nel cestino",
            "resultsCapped": "mostrati i primi :limit",
            "searchAdvanced": "Ricerca avanzata",
            "searchAdvancedHint": "Filtra per spazio, assegnatario, priorità, date e altro",
            "search": "Cerca",
            "searchPlaceholder": "Cerca spazi, attività, note e file…",
            "assignee": "Assegnatario",
            "close": "Chiudi",
            "paletteGoTo": "Vai a",
            "paletteDo": "Fai",
            "paletteNewTask": "Nuovo task",
            "paletteNewNote": "Nuova nota",
            "paletteHome": "Pagina iniziale",
            "paletteMine": "I miei task",
            "palettePlan": "Piano",
            "paletteHeld": "Rimandati e un giorno",
            "paletteSettings": "Impostazioni",
            "paletteTheme": "Cambia tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "es": {
        "labels": {
            "searchFilters": "Acota la búsqueda",
            "searchKindTasks": "Tareas",
            "searchKindNotes": "Notas",
            "searchKindFiles": "Archivos",
            "searchKindOffPerson": "Una nota y un archivo no tienen responsable: quita la persona para buscarlos",
            "anyAssignee": "Cualquiera",
            "searchPickMe": "Yo",
            "searchPickUnassigned": "Nadie",
            "searchPickNoPeople": "Ningún colega entre quien elegir: los espacios que ves no tienen otros miembros.",
            "space": "Espacio",
            "anySpace": "Cualquier espacio",
            "searchPickNoSpaces": "Ningún espacio entre los que elegir.",
            "searchPickFilter": "Escribe para acotar esta lista…",
            "searchPrompt": "Buscar espacios, tareas, notas y archivos…",
            "noResults": "Nada coincide con «:term».",
            "noResultsNarrowed": "Nada coincide con «:term» con estos filtros.",
            "noResultsTrash": "Puede que se haya eliminado: busca en la papelera",
            "resultsCapped": "mostrando los primeros :limit",
            "searchAdvanced": "Búsqueda avanzada",
            "searchAdvancedHint": "Filtra por espacio, responsable, prioridad, fechas y más",
            "search": "Buscar",
            "searchPlaceholder": "Buscar espacios, tareas, notas y archivos…",
            "assignee": "Responsable",
            "close": "Cerrar",
            "paletteGoTo": "Ir a",
            "paletteDo": "Hacer",
            "paletteNewTask": "Nueva tarea",
            "paletteNewNote": "Nueva nota",
            "paletteHome": "Inicio",
            "paletteMine": "Mis tareas",
            "palettePlan": "Planificador",
            "paletteHeld": "Pospuestas y algún día",
            "paletteSettings": "Ajustes",
            "paletteTheme": "Cambiar de tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "bg": {
        "labels": {
            "searchFilters": "Стеснете търсенето",
            "searchKindTasks": "Задачи",
            "searchKindNotes": "Бележки",
            "searchKindFiles": "Файлове",
            "searchKindOffPerson": "Бележка и файл нямат правоприемник - изчистете лицето, за да ги търсите",
            "anyAssignee": "Всеки",
            "searchPickMe": "Аз",
            "searchPickUnassigned": "Никой",
            "searchPickNoPeople": "Няма колеги, от които да избирате — пространствата, които виждате, нямат други членове.",
            "space": "Пространство",
            "anySpace": "Всякакво пространство",
            "searchPickNoSpaces": "Няма места за избор.",
            "searchPickFilter": "Въведете, за да стесните този списък...",
            "searchPrompt": "Търсене на пространства, задачи, бележки и файлове…",
            "noResults": "Нищо не съответства на „:term“.",
            "noResultsNarrowed": "Нищо не съответства на „:term“ с тези филтри.",
            "noResultsTrash": "Може да е изтрито — погледнете в кошчето",
            "resultsCapped": ", показващ първия :limit",
            "searchAdvanced": "Разширено търсене",
            "searchAdvancedHint": "Филтрирайте по пространство, правоприемник, приоритет, дати и др",
            "search": "Търсене",
            "searchPlaceholder": "Търсене на пространства, задачи, бележки и файлове…",
            "assignee": "Отговорник",
            "close": "Затвори",
            "paletteGoTo": "Към",
            "paletteDo": "Действия",
            "paletteNewTask": "Нова задача",
            "paletteNewNote": "Нова бележка",
            "paletteHome": "Начало",
            "paletteMine": "Моите задачи",
            "palettePlan": "План",
            "paletteHeld": "Отложени и някой ден",
            "paletteSettings": "Настройки",
            "paletteTheme": "Смени темата"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "cs": {
        "labels": {
            "searchFilters": "Zužte vyhledávání",
            "searchKindTasks": "Úkoly",
            "searchKindNotes": "Poznámky",
            "searchKindFiles": "Soubory",
            "searchKindOffPerson": "Poznámka a soubor nemají žádného příjemce – vymažte osobu a prohledejte je",
            "anyAssignee": "Kdokoli",
            "searchPickMe": "Já",
            "searchPickUnassigned": "Nikdo",
            "searchPickNoPeople": "Žádní kolegové na výběr — prostory, které vidíte, nemají žádné další členy.",
            "space": "Prostor",
            "anySpace": "Libovolný prostor",
            "searchPickNoSpaces": "Žádná místa na výběr.",
            "searchPickFilter": "Zadejte pro zúžení tohoto seznamu…",
            "searchPrompt": "Hledat prostory, úkoly, poznámky a soubory…",
            "noResults": "Nic neodpovídá „:term“.",
            "noResultsNarrowed": "S těmito filtry nic neodpovídá „:term“.",
            "noResultsTrash": "Možná byl smazán – podívejte se do koše",
            "resultsCapped": "zobrazující první :limit",
            "searchAdvanced": "Pokročilé vyhledávání",
            "searchAdvancedHint": "Filtrujte podle prostoru, příjemce, priority, data a dalších",
            "search": "Hledat",
            "searchPlaceholder": "Hledat prostory, úkoly, poznámky a soubory…",
            "assignee": "Řešitel",
            "close": "Zavřít",
            "paletteGoTo": "Přejít na",
            "paletteDo": "Akce",
            "paletteNewTask": "Nový úkol",
            "paletteNewNote": "Nová poznámka",
            "paletteHome": "Domů",
            "paletteMine": "Moje úkoly",
            "palettePlan": "Plán",
            "paletteHeld": "Odložené a jednou",
            "paletteSettings": "Nastavení",
            "paletteTheme": "Přepnout motiv"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "da": {
        "labels": {
            "searchFilters": "Indsnævre søgningen",
            "searchKindTasks": "Opgaver",
            "searchKindNotes": "Noter",
            "searchKindFiles": "Filer",
            "searchKindOffPerson": "En note og en fil har ingen tildelt - ryd personen for at søge i dem",
            "anyAssignee": "Enhver",
            "searchPickMe": "Mig",
            "searchPickUnassigned": "Ingen",
            "searchPickNoPeople": "Ingen kolleger at vælge imellem - de rum, du kan se, har ingen andre medlemmer.",
            "space": "Område",
            "anySpace": "Ethvert mellemrum",
            "searchPickNoSpaces": "Ingen pladser at vælge imellem.",
            "searchPickFilter": "Indtast for at indsnævre denne liste...",
            "searchPrompt": "Søg i rum, opgaver, noter og filer…",
            "noResults": "Intet matcher \":term\".",
            "noResultsNarrowed": "Intet matcher \":term\" med disse filtre.",
            "noResultsTrash": "Det kan være blevet slettet - kig i skraldespanden",
            "resultsCapped": "viser den første :limit",
            "searchAdvanced": "Avanceret søgning",
            "searchAdvancedHint": "Filtrer efter mellemrum, modtager, prioritet, datoer og mere",
            "search": "Søg",
            "searchPlaceholder": "Søg i rum, opgaver, noter og filer…",
            "assignee": "Ansvarlig",
            "close": "Luk",
            "paletteGoTo": "Gå til",
            "paletteDo": "Handlinger",
            "paletteNewTask": "Ny opgave",
            "paletteNewNote": "Ny note",
            "paletteHome": "Hjem",
            "paletteMine": "Mine opgaver",
            "palettePlan": "Plan",
            "paletteHeld": "Udskudt og en dag",
            "paletteSettings": "Indstillinger",
            "paletteTheme": "Skift tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "de": {
        "labels": {
            "searchFilters": "Grenzen Sie die Suche ein",
            "searchKindTasks": "Aufgaben",
            "searchKindNotes": "Notizen",
            "searchKindFiles": "Dateien",
            "searchKindOffPerson": "Eine Notiz und eine Datei haben keinen Beauftragten – geben Sie der Person die Erlaubnis, sie zu durchsuchen",
            "anyAssignee": "Jedermann",
            "searchPickMe": "Ich",
            "searchPickUnassigned": "Niemand",
            "searchPickNoPeople": "Keine Kollegen zur Auswahl – die Räume, die Sie sehen, haben keine anderen Mitglieder.",
            "space": "Bereich",
            "anySpace": "Beliebiger Raum",
            "searchPickNoSpaces": "Keine Bereiche zur Auswahl.",
            "searchPickFilter": "Geben Sie Folgendes ein, um diese Liste einzugrenzen…",
            "searchPrompt": "Bereiche, Aufgaben, Notizen und Dateien suchen…",
            "noResults": "Nichts stimmt mit „:term“ überein.",
            "noResultsNarrowed": "Bei diesen Filtern stimmt nichts mit „:term“ überein.",
            "noResultsTrash": "Möglicherweise wurde es gelöscht – schauen Sie in den Papierkorb",
            "resultsCapped": "zeigt den ersten :limit",
            "searchAdvanced": "Erweiterte Suche",
            "searchAdvancedHint": "Filtern Sie nach Bereich, Beauftragter, Priorität, Datum und mehr",
            "search": "Suche",
            "searchPlaceholder": "Bereiche, Aufgaben, Notizen und Dateien suchen…",
            "assignee": "Zuständige Person",
            "close": "Schließen",
            "paletteGoTo": "Gehe zu",
            "paletteDo": "Aktionen",
            "paletteNewTask": "Neue Aufgabe",
            "paletteNewNote": "Neue Notiz",
            "paletteHome": "Startseite",
            "paletteMine": "Meine Aufgaben",
            "palettePlan": "Plan",
            "paletteHeld": "Zurückgestellt & irgendwann",
            "paletteSettings": "Einstellungen",
            "paletteTheme": "Design wechseln"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "el": {
        "labels": {
            "searchFilters": "Περιορίστε την αναζήτηση",
            "searchKindTasks": "Εργασίες",
            "searchKindNotes": "Σημειώσεις",
            "searchKindFiles": "Αρχεία",
            "searchKindOffPerson": "Μια σημείωση και ένα αρχείο δεν έχουν ανάδοχο — καθαρίστε το άτομο για να τα αναζητήσετε",
            "anyAssignee": "Οποιοσδήποτε",
            "searchPickMe": "Εγώ",
            "searchPickUnassigned": "Κανείς",
            "searchPickNoPeople": "Δεν υπάρχουν συνάδελφοι για να διαλέξετε — οι χώροι που μπορείτε να δείτε δεν έχουν άλλα μέλη.",
            "space": "Χώρος",
            "anySpace": "Οποιοσδήποτε χώρος",
            "searchPickNoSpaces": "Δεν υπάρχουν κενά για να διαλέξετε.",
            "searchPickFilter": "Πληκτρολογήστε για να περιορίσετε αυτήν τη λίστα…",
            "searchPrompt": "Αναζήτηση χώρων, εργασιών, σημειώσεων και αρχείων…",
            "noResults": "Τίποτα δεν ταιριάζει με το \":term\".",
            "noResultsNarrowed": "Τίποτα δεν ταιριάζει με το \":term\" με αυτά τα φίλτρα.",
            "noResultsTrash": "Μπορεί να έχει διαγραφεί — κοιτάξτε στον κάδο",
            "resultsCapped": "που δείχνει το πρώτο :limit",
            "searchAdvanced": "Σύνθετη αναζήτηση",
            "searchAdvancedHint": "Φιλτράρισμα κατά διάστημα, ανάδοχο, προτεραιότητα, ημερομηνίες και άλλα",
            "search": "Αναζήτηση",
            "searchPlaceholder": "Αναζήτηση χώρων, εργασιών, σημειώσεων και αρχείων…",
            "assignee": "Υπεύθυνος",
            "close": "Κλείσιμο",
            "paletteGoTo": "Μετάβαση σε",
            "paletteDo": "Ενέργειες",
            "paletteNewTask": "Νέα εργασία",
            "paletteNewNote": "Νέα σημείωση",
            "paletteHome": "Αρχική",
            "paletteMine": "Οι εργασίες μου",
            "palettePlan": "Πλάνο",
            "paletteHeld": "Αναβληθείσες και κάποτε",
            "paletteSettings": "Ρυθμίσεις",
            "paletteTheme": "Αλλαγή θέματος"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "fi": {
        "labels": {
            "searchFilters": "Tarkenna hakua",
            "searchKindTasks": "Tehtävät",
            "searchKindNotes": "Muistiinpanot",
            "searchKindFiles": "Tiedostot",
            "searchKindOffPerson": "Muistiinpanolla ja tiedostolla ei ole saajaa – tyhjennä henkilö hakemaan niitä",
            "anyAssignee": "Kuka tahansa",
            "searchPickMe": "Minä",
            "searchPickUnassigned": "Ei kukaan",
            "searchPickNoPeople": "Ei kollegoita, joista valita – näkemissäsi tiloissa ei ole muita jäseniä.",
            "space": "Tila",
            "anySpace": "Mikä tahansa väli",
            "searchPickNoSpaces": "Ei tiloja, joista valita.",
            "searchPickFilter": "Rajaa tätä luetteloa kirjoittamalla…",
            "searchPrompt": "Hae tiloja, tehtäviä, muistiinpanoja ja tiedostoja…",
            "noResults": "Mikään ei vastaa sanaa \":term\".",
            "noResultsNarrowed": "Näillä suodattimilla ei löytynyt tuloksia haulle ”:term”.",
            "noResultsTrash": "Se on saatettu poistaa – katso roskakoriin",
            "resultsCapped": ", jossa näkyy ensimmäinen :limit",
            "searchAdvanced": "Tarkennettu haku",
            "searchAdvancedHint": "Suodata tilan, valtuutetun, prioriteetin, päivämäärien ja muiden mukaan",
            "search": "Haku",
            "searchPlaceholder": "Hae tiloja, tehtäviä, muistiinpanoja ja tiedostoja…",
            "assignee": "Vastuuhenkilö",
            "close": "Sulje",
            "paletteGoTo": "Siirry",
            "paletteDo": "Toiminnot",
            "paletteNewTask": "Uusi tehtävä",
            "paletteNewNote": "Uusi muistiinpano",
            "paletteHome": "Etusivu",
            "paletteMine": "Omat tehtävät",
            "palettePlan": "Suunnitelma",
            "paletteHeld": "Lykätyt ja joskus",
            "paletteSettings": "Asetukset",
            "paletteTheme": "Vaihda teema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "fr": {
        "labels": {
            "searchFilters": "Affiner la recherche",
            "searchKindTasks": "Tâches",
            "searchKindNotes": "Notes",
            "searchKindFiles": "Fichiers",
            "searchKindOffPerson": "Une note et un dossier n'ont pas de cessionnaire — autorisez la personne à les rechercher",
            "anyAssignee": "N'importe qui",
            "searchPickMe": "Moi",
            "searchPickUnassigned": "Personne",
            "searchPickNoPeople": "Aucun collègue parmi lequel choisir : les espaces que vous pouvez voir n'ont aucun autre membre.",
            "space": "Espace",
            "anySpace": "N'importe quel espace",
            "searchPickNoSpaces": "Aucun espace parmi lequel choisir.",
            "searchPickFilter": "Tapez pour affiner cette liste…",
            "searchPrompt": "Rechercher des espaces, tâches, notes et fichiers…",
            "noResults": "Rien ne correspond à « :term ».",
            "noResultsNarrowed": "Rien ne correspond à « :term » avec ces filtres.",
            "noResultsTrash": "Il a peut-être été supprimé — regardez dans la corbeille",
            "resultsCapped": "montrant le premier :limit",
            "searchAdvanced": "Recherche avancée",
            "searchAdvancedHint": "Filtrer par espace, responsable, priorité, dates et plus",
            "search": "Recherche",
            "searchPlaceholder": "Rechercher des espaces, tâches, notes et fichiers…",
            "assignee": "Responsable",
            "close": "Fermer",
            "paletteGoTo": "Aller à",
            "paletteDo": "Faire",
            "paletteNewTask": "Nouvelle tâche",
            "paletteNewNote": "Nouvelle note",
            "paletteHome": "Accueil",
            "paletteMine": "Mes tâches",
            "palettePlan": "Planifier",
            "paletteHeld": "Reportées et un jour",
            "paletteSettings": "Paramètres",
            "paletteTheme": "Changer de thème"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "hu": {
        "labels": {
            "searchFilters": "Szűkítse a keresést",
            "searchKindTasks": "Feladatok",
            "searchKindNotes": "Jegyzetek",
            "searchKindFiles": "Fájlok",
            "searchKindOffPerson": "Egy jegyzetnek és egy fájlnak nincs engedményezettje – törölje a személyt a kereséshez",
            "anyAssignee": "Bárki",
            "searchPickMe": "Én",
            "searchPickUnassigned": "Senki",
            "searchPickNoPeople": "Nincsenek kollégák, akik közül választhatnak – a látható tereknek nincs más tagja.",
            "space": "Tér",
            "anySpace": "Bármely szóköz",
            "searchPickNoSpaces": "Nincs szabad szóköz.",
            "searchPickFilter": "Írja be a lista szűkítéséhez…",
            "searchPrompt": "Terek, feladatok, jegyzetek és fájlok keresése…",
            "noResults": "Semmi sem felel meg a „:term” kifejezésnek.",
            "noResultsNarrowed": "Ezekkel a szűrőkkel semmi sem felel meg a „:term” kifejezésnek.",
            "noResultsTrash": "Lehet, hogy törölték – nézze meg a kukában",
            "resultsCapped": ", amelyen az első :limit látható",
            "searchAdvanced": "Speciális keresés",
            "searchAdvancedHint": "Szűrés szóköz, megbízott, prioritás, dátum és egyebek szerint",
            "search": "Keresés",
            "searchPlaceholder": "Terek, feladatok, jegyzetek és fájlok keresése…",
            "assignee": "Felelős",
            "close": "Bezár",
            "paletteGoTo": "Ugrás ide",
            "paletteDo": "Műveletek",
            "paletteNewTask": "Új feladat",
            "paletteNewNote": "Új jegyzet",
            "paletteHome": "Kezdőlap",
            "paletteMine": "Saját feladatok",
            "palettePlan": "Terv",
            "paletteHeld": "Elhalasztva és egyszer",
            "paletteSettings": "Beállítások",
            "paletteTheme": "Téma váltása"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "id": {
        "labels": {
            "searchFilters": "Persempit pencarian",
            "searchKindTasks": "Tugas",
            "searchKindNotes": "Catatan",
            "searchKindFiles": "File",
            "searchKindOffPerson": "Catatan dan file tidak memiliki penerima tugas — izinkan orang untuk mencarinya",
            "anyAssignee": "Siapapun",
            "searchPickMe": "Saya",
            "searchPickUnassigned": "Tidak ada",
            "searchPickNoPeople": "Tidak ada kolega yang dapat dipilih — ruang yang Anda lihat tidak memiliki anggota lain.",
            "space": "Ruang",
            "anySpace": "Spasi apa saja",
            "searchPickNoSpaces": "Tidak ada spasi untuk dipilih.",
            "searchPickFilter": "Ketik untuk mempersempit daftar ini…",
            "searchPrompt": "Cari ruang, tugas, catatan, dan berkas…",
            "noResults": "Tidak ada yang cocok dengan “:term”.",
            "noResultsNarrowed": "Tidak ada yang cocok dengan “:term” dengan filter ini.",
            "noResultsTrash": "Mungkin sudah terhapus — lihat di tempat sampah",
            "resultsCapped": "menunjukkan :limit pertama",
            "searchAdvanced": "Pencarian lanjutan",
            "searchAdvancedHint": "Filter berdasarkan ruang, penerima tugas, prioritas, tanggal, dan lainnya",
            "search": "Pencarian",
            "searchPlaceholder": "Cari ruang, tugas, catatan, dan berkas…",
            "assignee": "Penanggung jawab",
            "close": "Tutup",
            "paletteGoTo": "Buka",
            "paletteDo": "Aksi",
            "paletteNewTask": "Tugas baru",
            "paletteNewNote": "Catatan baru",
            "paletteHome": "Beranda",
            "paletteMine": "Tugas saya",
            "palettePlan": "Rencana",
            "paletteHeld": "Ditunda & suatu hari",
            "paletteSettings": "Pengaturan",
            "paletteTheme": "Ganti tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "ja": {
        "labels": {
            "searchFilters": "検索を絞り込む",
            "searchKindTasks": "タスク",
            "searchKindNotes": "ノート",
            "searchKindFiles": "ファイル",
            "searchKindOffPerson": "メモとファイルが割り当てられていない - それらを検索するために人をクリア",
            "anyAssignee": "誰でも",
            "searchPickMe": "メイト",
            "searchPickUnassigned": "誰もいない",
            "searchPickNoPeople": "同僚が選ぶべきことのできない — 他のメンバーがいないと見える空間。",
            "space": "スペース",
            "anySpace": "あらゆるスペース",
            "searchPickNoSpaces": "スペースが選べない",
            "searchPickFilter": "このリストを絞り込むタイプ",
            "searchPrompt": "スペース、タスク、ノート、ファイルを検索…",
            "noResults": "何もマッチしません。:term. . . .",
            "noResultsNarrowed": "何もマッチしません。:termこれらのフィルターを使って「」。",
            "noResultsTrash": "削除されたことがあります。 — ビンを見る",
            "resultsCapped": "最初に表示する :limit",
            "searchAdvanced": "高度な検索",
            "searchAdvancedHint": "スペース、割り当て、優先順位、日付などによるフィルタ",
            "search": "検索する",
            "searchPlaceholder": "スペース、タスク、ノート、ファイルを検索…",
            "assignee": "担当者",
            "close": "閉じる",
            "paletteGoTo": "移動",
            "paletteDo": "操作",
            "paletteNewTask": "新しいタスク",
            "paletteNewNote": "新しいノート",
            "paletteHome": "ホーム",
            "paletteMine": "自分のタスク",
            "palettePlan": "プラン",
            "paletteHeld": "スヌーズ中といつか",
            "paletteSettings": "設定",
            "paletteTheme": "テーマを切り替え"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "ko": {
        "labels": {
            "searchFilters": "검색을 화살표",
            "searchKindTasks": "작업",
            "searchKindNotes": "메모",
            "searchKindFiles": "파일 형식",
            "searchKindOffPerson": "참고 및 파일에는 할당자가 없습니다. - 그들을 검색하기 위해 사람을 지우십시오.",
            "anyAssignee": "이름 *",
            "searchPickMe": "뚱 베어",
            "searchPickUnassigned": "이름 *",
            "searchPickNoPeople": "어떤 동료가 선택할 수 없습니다. — 당신이 다른 회원을 볼 수있는 공간.",
            "space": "공간",
            "anySpace": "모든 공간",
            "searchPickNoSpaces": "선택할 수있는 공간 없음.",
            "searchPickFilter": "이 목록을 좁은에 유형 ...",
            "searchPrompt": "스페이스, 작업, 노트 및 파일 검색…",
            "noResults": "아무것도 일치 “:term...",
            "noResultsNarrowed": "아무것도 일치 “:term\"이 필터와 함께.",
            "noResultsTrash": "삭제되었습니다. — 빈에서 살펴",
            "resultsCapped": "첫 번째 표시 :limit",
            "searchAdvanced": "고급 검색",
            "searchAdvancedHint": "공간, 할당, 우선 순위, 날짜 및 더 많은 필터",
            "search": "검색",
            "searchPlaceholder": "스페이스, 작업, 노트 및 파일 검색…",
            "assignee": "담당자",
            "close": "뚱 베어",
            "paletteGoTo": "이동",
            "paletteDo": "동작",
            "paletteNewTask": "새 작업",
            "paletteNewNote": "새 메모",
            "paletteHome": "홈",
            "paletteMine": "내 작업",
            "palettePlan": "플랜",
            "paletteHeld": "미룸 및 언젠가",
            "paletteSettings": "설정",
            "paletteTheme": "테마 전환"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "nb": {
        "labels": {
            "searchFilters": "Begrens søket",
            "searchKindTasks": "Oppgaver",
            "searchKindNotes": "Notater",
            "searchKindFiles": "Filer",
            "searchKindOffPerson": "Et notat og en fil har ingen rettighetshaver - fjern personen for å søke i dem",
            "anyAssignee": "Hvem som helst",
            "searchPickMe": "Meg",
            "searchPickUnassigned": "Ingen",
            "searchPickNoPeople": "Ingen kolleger å velge mellom – områdene du kan se har ingen andre medlemmer.",
            "space": "Område",
            "anySpace": "Hvilken som helst plass",
            "searchPickNoSpaces": "Ingen mellomrom å velge mellom.",
            "searchPickFilter": "Skriv for å begrense denne listen...",
            "searchPrompt": "Søk etter områder, oppgaver, notater og filer…",
            "noResults": "Ingenting samsvarer med \":term\".",
            "noResultsNarrowed": "Ingenting samsvarer med \":term\" med disse filtrene.",
            "noResultsTrash": "Det kan ha blitt slettet – se i søppelbøtta",
            "resultsCapped": "viser den første :limit",
            "searchAdvanced": "Avansert søk",
            "searchAdvancedHint": "Filtrer etter plass, mottaker, prioritet, datoer og mer",
            "search": "Søk",
            "searchPlaceholder": "Søk etter områder, oppgaver, notater og filer…",
            "assignee": "Ansvarlig",
            "close": "Lukk",
            "paletteGoTo": "Gå til",
            "paletteDo": "Handlinger",
            "paletteNewTask": "Ny oppgave",
            "paletteNewNote": "Nytt notat",
            "paletteHome": "Hjem",
            "paletteMine": "Mine oppgaver",
            "palettePlan": "Plan",
            "paletteHeld": "Utsatt og en dag",
            "paletteSettings": "Innstillinger",
            "paletteTheme": "Bytt tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "nl": {
        "labels": {
            "searchFilters": "Beperk de zoekopdracht",
            "searchKindTasks": "Taken",
            "searchKindNotes": "Notities",
            "searchKindFiles": "Bestanden",
            "searchKindOffPerson": "Een notitie en een bestand hebben geen rechtverkrijgende – geef de persoon toestemming om ze te doorzoeken",
            "anyAssignee": "Iedereen",
            "searchPickMe": "Ik",
            "searchPickUnassigned": "Niemand",
            "searchPickNoPeople": "Geen collega's om uit te kiezen; de ruimtes die je ziet, hebben geen andere leden.",
            "space": "Ruimte",
            "anySpace": "Elke ruimte",
            "searchPickNoSpaces": "Geen spaties om uit te kiezen.",
            "searchPickFilter": "Typ om deze lijst te verkleinen...",
            "searchPrompt": "Zoek ruimtes, taken, notities en bestanden…",
            "noResults": "Niets komt overeen met “:term”.",
            "noResultsNarrowed": "Niets komt overeen met “:term” met deze filters.",
            "noResultsTrash": "Mogelijk is het verwijderd – kijk in de prullenbak",
            "resultsCapped": "met de eerste :limit",
            "searchAdvanced": "Geavanceerd zoeken",
            "searchAdvancedHint": "Filter op ruimte, rechthebbende, prioriteit, datums en meer",
            "search": "Zoeken",
            "searchPlaceholder": "Zoek ruimtes, taken, notities en bestanden…",
            "assignee": "Toegewezen aan",
            "close": "Sluiten",
            "paletteGoTo": "Ga naar",
            "paletteDo": "Acties",
            "paletteNewTask": "Nieuwe taak",
            "paletteNewNote": "Nieuwe notitie",
            "paletteHome": "Startpagina",
            "paletteMine": "Mijn taken",
            "palettePlan": "Plannen",
            "paletteHeld": "Uitgesteld en ooit",
            "paletteSettings": "Instellingen",
            "paletteTheme": "Thema wisselen"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "pl": {
        "labels": {
            "searchFilters": "Zawęź wyszukiwanie",
            "searchKindTasks": "Zadania",
            "searchKindNotes": "Notatki",
            "searchKindFiles": "Pliki",
            "searchKindOffPerson": "Notatka i plik nie mają przypisanego — potwierdź tę osobę, aby je przeszukała",
            "anyAssignee": "Każdy",
            "searchPickMe": "Ja",
            "searchPickUnassigned": "Nikt",
            "searchPickNoPeople": "Brak współpracowników do wyboru — przestrzenie, które widzisz, nie mają innych członków.",
            "space": "Przestrzeń",
            "anySpace": "Dowolna przestrzeń",
            "searchPickNoSpaces": "Brak spacji do wyboru.",
            "searchPickFilter": "Wpisz, aby zawęzić tę listę…",
            "searchPrompt": "Szukaj przestrzeni, zadań, notatek i plików…",
            "noResults": "Nic nie pasuje do „:term”.",
            "noResultsNarrowed": "Z tymi filtrami nic nie pasuje do „:term”.",
            "noResultsTrash": "Być może został usunięty — zajrzyj do kosza",
            "resultsCapped": "przedstawiający pierwszy :limit",
            "searchAdvanced": "Wyszukiwanie zaawansowane",
            "searchAdvancedHint": "Filtruj według miejsca, osoby przypisanej, priorytetu, dat i innych",
            "search": "Szukaj",
            "searchPlaceholder": "Szukaj przestrzeni, zadań, notatek i plików…",
            "assignee": "Osoba odpowiedzialna",
            "close": "Zamknij",
            "paletteGoTo": "Przejdź do",
            "paletteDo": "Akcje",
            "paletteNewTask": "Nowe zadanie",
            "paletteNewNote": "Nowa notatka",
            "paletteHome": "Strona główna",
            "paletteMine": "Moje zadania",
            "palettePlan": "Plan",
            "paletteHeld": "Odłożone i kiedyś",
            "paletteSettings": "Ustawienia",
            "paletteTheme": "Zmień motyw"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "pt-BR": {
        "labels": {
            "searchFilters": "Limite a pesquisa",
            "searchKindTasks": "Tarefas",
            "searchKindNotes": "Notas",
            "searchKindFiles": "Arquivos",
            "searchKindOffPerson": "Uma nota e um arquivo não têm destinatário – libere a pessoa para pesquisá-los",
            "anyAssignee": "Qualquer um",
            "searchPickMe": "Eu",
            "searchPickUnassigned": "Ninguém",
            "searchPickNoPeople": "Não há colegas para escolher — os espaços que você pode ver não têm outros membros.",
            "space": "Espaço",
            "anySpace": "Qualquer espaço",
            "searchPickNoSpaces": "Não há espaços para escolher.",
            "searchPickFilter": "Digite para restringir esta lista…",
            "searchPrompt": "Buscar espaços, tarefas, notas e arquivos…",
            "noResults": "Nada corresponde a “:term”.",
            "noResultsNarrowed": "Nada corresponde a “:term” com esses filtros.",
            "noResultsTrash": "Pode ter sido excluído - procure na lixeira",
            "resultsCapped": "mostrando o primeiro :limit",
            "searchAdvanced": "Pesquisa avançada",
            "searchAdvancedHint": "Filtrar por espaço, responsável, prioridade, datas e muito mais",
            "search": "Pesquisa",
            "searchPlaceholder": "Buscar espaços, tarefas, notas e arquivos…",
            "assignee": "Responsável",
            "close": "Fechar",
            "paletteGoTo": "Ir para",
            "paletteDo": "Fazer",
            "paletteNewTask": "Nova tarefa",
            "paletteNewNote": "Nova nota",
            "paletteHome": "Início",
            "paletteMine": "Minhas tarefas",
            "palettePlan": "Plano",
            "paletteHeld": "Adiadas e algum dia",
            "paletteSettings": "Configurações",
            "paletteTheme": "Trocar tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "pt-PT": {
        "labels": {
            "searchFilters": "Limite a pesquisa",
            "searchKindTasks": "Tarefas",
            "searchKindNotes": "Notas",
            "searchKindFiles": "Arquivos",
            "searchKindOffPerson": "Uma nota e um arquivo não têm destinatário – libere a pessoa para pesquisá-los",
            "anyAssignee": "Qualquer um",
            "searchPickMe": "Eu",
            "searchPickUnassigned": "Ninguém",
            "searchPickNoPeople": "Não há colegas para escolher — os espaços que você pode ver não têm outros membros.",
            "space": "Espaço",
            "anySpace": "Qualquer espaço",
            "searchPickNoSpaces": "Não há espaços para escolher.",
            "searchPickFilter": "Digite para restringir esta lista…",
            "searchPrompt": "Pesquisar espaços, tarefas, notas e ficheiros…",
            "noResults": "Nada corresponde a “:term”.",
            "noResultsNarrowed": "Nada corresponde a “:term” com esses filtros.",
            "noResultsTrash": "Pode ter sido excluído - procure na lixeira",
            "resultsCapped": "mostrando o primeiro :limit",
            "searchAdvanced": "Pesquisa avançada",
            "searchAdvancedHint": "Filtrar por espaço, responsável, prioridade, datas e muito mais",
            "search": "Pesquisa",
            "searchPlaceholder": "Pesquisar espaços, tarefas, notas e ficheiros…",
            "assignee": "Responsável",
            "close": "Fechar",
            "paletteGoTo": "Ir para",
            "paletteDo": "Fazer",
            "paletteNewTask": "Nova tarefa",
            "paletteNewNote": "Nova nota",
            "paletteHome": "Início",
            "paletteMine": "As minhas tarefas",
            "palettePlan": "Plano",
            "paletteHeld": "Adiadas e algum dia",
            "paletteSettings": "Definições",
            "paletteTheme": "Mudar de tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "ro": {
        "labels": {
            "searchFilters": "Restrângeți căutarea",
            "searchKindTasks": "Sarcini",
            "searchKindNotes": "Notițe",
            "searchKindFiles": "Fișiere",
            "searchKindOffPerson": "O notă și un fișier nu au un cesionar - ștergeți persoana să le caute",
            "anyAssignee": "Oricine",
            "searchPickMe": "Eu",
            "searchPickUnassigned": "Nimeni",
            "searchPickNoPeople": "Nu există colegi din care să aleagă — spațiile pe care le puteți vedea nu au alți membri.",
            "space": "Spațiu",
            "anySpace": "Orice spațiu",
            "searchPickNoSpaces": "Nu există spații din care să alegeți.",
            "searchPickFilter": "Tastați pentru a restrânge această listă...",
            "searchPrompt": "Caută spații, sarcini, note și fișiere…",
            "noResults": "Nimic nu se potrivește cu „:term”.",
            "noResultsNarrowed": "Nimic nu se potrivește cu „:term” cu aceste filtre.",
            "noResultsTrash": "Este posibil să fi fost șters - uitați-vă în coș",
            "resultsCapped": "arătând primul :limit",
            "searchAdvanced": "Căutare avansată",
            "searchAdvancedHint": "Filtrați după spațiu, destinatar, prioritate, date și multe altele",
            "search": "Căutați",
            "searchPlaceholder": "Caută spații, sarcini, note și fișiere…",
            "assignee": "Responsabil",
            "close": "Închide",
            "paletteGoTo": "Mergi la",
            "paletteDo": "Acțiuni",
            "paletteNewTask": "Sarcină nouă",
            "paletteNewNote": "Notă nouă",
            "paletteHome": "Acasă",
            "paletteMine": "Sarcinile mele",
            "palettePlan": "Plan",
            "paletteHeld": "Amânate și cândva",
            "paletteSettings": "Setări",
            "paletteTheme": "Schimbă tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "sk": {
        "labels": {
            "searchFilters": "Zúžte vyhľadávanie",
            "searchKindTasks": "Úlohy",
            "searchKindNotes": "Poznámky",
            "searchKindFiles": "Súbory",
            "searchKindOffPerson": "Poznámka a súbor nemajú žiadneho príjemcu – vymažte osobu, aby ste ich prehľadali",
            "anyAssignee": "Ktokoľvek",
            "searchPickMe": "Ja",
            "searchPickUnassigned": "Nikto",
            "searchPickNoPeople": "Na výber nie sú žiadni kolegovia – priestory, ktoré vidíte, nemajú žiadnych iných členov.",
            "space": "Priestor",
            "anySpace": "Akýkoľvek priestor",
            "searchPickNoSpaces": "Žiadne medzery na výber.",
            "searchPickFilter": "Zadajte, ak chcete tento zoznam zúžiť…",
            "searchPrompt": "Hľadať priestory, úlohy, poznámky a súbory…",
            "noResults": "Nič nezodpovedá „:term“.",
            "noResultsNarrowed": "Nič sa nezhoduje s „:term“ s týmito filtrami.",
            "noResultsTrash": "Možno bol vymazaný – pozrite sa do koša",
            "resultsCapped": "zobrazujúci prvý :limit",
            "searchAdvanced": "Rozšírené vyhľadávanie",
            "searchAdvancedHint": "Filtrujte podľa priestoru, príjemcu, priority, dátumov a ďalších",
            "search": "Hľadaj",
            "searchPlaceholder": "Hľadať priestory, úlohy, poznámky a súbory…",
            "assignee": "Zodpovedná osoba",
            "close": "Zavrieť",
            "paletteGoTo": "Prejsť na",
            "paletteDo": "Akcie",
            "paletteNewTask": "Nová úloha",
            "paletteNewNote": "Nová poznámka",
            "paletteHome": "Domov",
            "paletteMine": "Moje úlohy",
            "palettePlan": "Plán",
            "paletteHeld": "Odložené a raz",
            "paletteSettings": "Nastavenia",
            "paletteTheme": "Prepnúť tému"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "sv": {
        "labels": {
            "searchFilters": "Begränsa sökningen",
            "searchKindTasks": "Uppgifter",
            "searchKindNotes": "Anteckningar",
            "searchKindFiles": "Filer",
            "searchKindOffPerson": "En anteckning och en fil har ingen mottagare – rensa personen för att söka i dem",
            "anyAssignee": "Vem som helst",
            "searchPickMe": "Jag",
            "searchPickUnassigned": "Ingen",
            "searchPickNoPeople": "Inga kollegor att välja mellan – utrymmena du kan se har inga andra medlemmar.",
            "space": "Utrymme",
            "anySpace": "Vilket utrymme som helst",
            "searchPickNoSpaces": "Inga utrymmen att välja mellan.",
            "searchPickFilter": "Skriv för att begränsa listan...",
            "searchPrompt": "Sök utrymmen, uppgifter, anteckningar och filer…",
            "noResults": "Ingenting matchar \":term\".",
            "noResultsNarrowed": "Ingenting matchar \":term\" med dessa filter.",
            "noResultsTrash": "Det kan ha tagits bort – titta i papperskorgen",
            "resultsCapped": "visar den första :limit",
            "searchAdvanced": "Avancerad sökning",
            "searchAdvancedHint": "Filtrera efter mellanslag, mottagare, prioritet, datum och mer",
            "search": "Sök",
            "searchPlaceholder": "Sök utrymmen, uppgifter, anteckningar och filer…",
            "assignee": "Ansvarig",
            "close": "Stäng",
            "paletteGoTo": "Gå till",
            "paletteDo": "Åtgärder",
            "paletteNewTask": "Ny uppgift",
            "paletteNewNote": "Ny anteckning",
            "paletteHome": "Hem",
            "paletteMine": "Mina uppgifter",
            "palettePlan": "Plan",
            "paletteHeld": "Uppskjutna och någon gång",
            "paletteSettings": "Inställningar",
            "paletteTheme": "Byt tema"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "tr": {
        "labels": {
            "searchFilters": "Aramayı daraltın",
            "searchKindTasks": "Görevler",
            "searchKindNotes": "Notlar",
            "searchKindFiles": "Dosyalar",
            "searchKindOffPerson": "Bir notun ve dosyanın atanan tarafı yoktur; onları arayacak kişiyi temizleyin",
            "anyAssignee": "Herkes",
            "searchPickMe": "Ben",
            "searchPickUnassigned": "Hiç kimse",
            "searchPickNoPeople": "Aralarından seçim yapabileceğiniz meslektaş yok; görebileceğiniz alanların başka üyesi yok.",
            "space": "Alan",
            "anySpace": "Herhangi bir boşluk",
            "searchPickNoSpaces": "Aralarından seçim yapabileceğiniz boşluk yok.",
            "searchPickFilter": "Bu listeyi daraltmak için yazın…",
            "searchPrompt": "Alan, görev, not ve dosya ara…",
            "noResults": "Hiçbir şey “:term” ile eşleşmiyor.",
            "noResultsNarrowed": "Bu filtrelerle “:term” ile eşleşen hiçbir şey yok.",
            "noResultsTrash": "Silinmiş olabilir — çöp kutusuna bakın",
            "resultsCapped": "ilk :limit'yi gösteriyor",
            "searchAdvanced": "Gelişmiş arama",
            "searchAdvancedHint": "Alana, atanan kişiye, önceliğe, tarihlere ve daha fazlasına göre filtreleyin",
            "search": "Ara",
            "searchPlaceholder": "Alan, görev, not ve dosya ara…",
            "assignee": "Atanan kişi",
            "close": "Kapat",
            "paletteGoTo": "Git",
            "paletteDo": "Eylemler",
            "paletteNewTask": "Yeni görev",
            "paletteNewNote": "Yeni not",
            "paletteHome": "Ana sayfa",
            "paletteMine": "Görevlerim",
            "palettePlan": "Plan",
            "paletteHeld": "Ertelenenler ve bir gün",
            "paletteSettings": "Ayarlar",
            "paletteTheme": "Temayı değiştir"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "uk": {
        "labels": {
            "searchFilters": "Звузити пошук",
            "searchKindTasks": "Завдання",
            "searchKindNotes": "Нотатки",
            "searchKindFiles": "Файли",
            "searchKindOffPerson": "Нотатка та файл не мають правонаступника — очистіть особу, щоб шукати в них",
            "anyAssignee": "Будь-хто",
            "searchPickMe": "Я",
            "searchPickUnassigned": "Ніхто",
            "searchPickNoPeople": "Немає колег на вибір — у чат-кімнатах, які ви бачите, немає інших учасників.",
            "space": "Простір",
            "anySpace": "Будь-який простір",
            "searchPickNoSpaces": "Немає місць для вибору.",
            "searchPickFilter": "Введіть, щоб звузити цей список…",
            "searchPrompt": "Пошук просторів, завдань, нотаток і файлів…",
            "noResults": "Нічого не відповідає «:term».",
            "noResultsNarrowed": "З цими фільтрами нічого не відповідає «:term».",
            "noResultsTrash": "Можливо, його видалено — подивіться в кошик",
            "resultsCapped": "показує перший :limit",
            "searchAdvanced": "Розширений пошук",
            "searchAdvancedHint": "Фільтрувати за простором, правонаступником, пріоритетом, датами тощо",
            "search": "Пошук",
            "searchPlaceholder": "Пошук просторів, завдань, нотаток і файлів…",
            "assignee": "Виконавець",
            "close": "Закрити",
            "paletteGoTo": "Перейти до",
            "paletteDo": "Дії",
            "paletteNewTask": "Нове завдання",
            "paletteNewNote": "Нова нотатка",
            "paletteHome": "Головна",
            "paletteMine": "Мої завдання",
            "palettePlan": "План",
            "paletteHeld": "Відкладені та колись",
            "paletteSettings": "Налаштування",
            "paletteTheme": "Змінити тему"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    },
    "zh-Hans": {
        "labels": {
            "searchFilters": "缩小搜索范围",
            "searchKindTasks": "任务",
            "searchKindNotes": "笔记",
            "searchKindFiles": "文件",
            "searchKindOffPerson": "一张纸条和一份档案没有受让人——可以让当事人搜查",
            "anyAssignee": "谁都行",
            "searchPickMe": "来,来,来",
            "searchPickUnassigned": "没有人",
            "searchPickNoPeople": "没有同事可以选择——你们可以看到的空间没有其他成员。",
            "space": "空间",
            "anySpace": "任意空格",
            "searchPickNoSpaces": "无空格可供选择 。",
            "searchPickFilter": "类型缩小此列表...",
            "searchPrompt": "搜索空间、任务、笔记和文件…",
            "noResults": "无任何匹配之处“:term“......”。",
            "noResultsNarrowed": "无任何匹配之处“:term”带有这些过滤器。",
            "noResultsTrash": "它可能已被删除——请查看垃圾箱",
            "resultsCapped": "显示第一个 :limit",
            "searchAdvanced": "高级搜索",
            "searchAdvancedHint": "按空间、受让人、优先权、日期和",
            "search": "寻觅",
            "searchPlaceholder": "搜索空间、任务、笔记和文件…",
            "assignee": "负责人",
            "close": "关闭",
            "paletteGoTo": "前往",
            "paletteDo": "操作",
            "paletteNewTask": "新任务",
            "paletteNewNote": "新笔记",
            "paletteHome": "首页",
            "paletteMine": "我的任务",
            "palettePlan": "计划",
            "paletteHeld": "已推迟和待定",
            "paletteSettings": "设置",
            "paletteTheme": "切换主题"
        },
        "maxLength": 120,
        "urls": {
            "trash": "/trash",
            "search": "/search",
            "go": {
                "home": {
                    "href": "/",
                    "inertia": true
                },
                "mine": {
                    "href": "/mine",
                    "inertia": true
                },
                "plan": {
                    "href": "/plan",
                    "inertia": true
                },
                "held": {
                    "href": "/mine?held=only",
                    "inertia": true
                },
                "settings": {
                    "href": "/account/profile",
                    "inertia": true
                },
                "newNote": {
                    "href": "/notes?new=1",
                    "inertia": true
                }
            }
        }
    }
};

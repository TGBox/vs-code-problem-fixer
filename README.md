# Auto-Fix All Open Files & Markdown Rules

Diese VS Code Extension behebt mit nur einem Klick alle automatisch lösbaren Linter- und Formatierungsprobleme in **allen aktuell geöffneten Dateien**, speichert diese direkt ab und bietet eine **Rückgängig-Funktion (Undo)** über alle geänderten Dateien hinweg.

Speziell optimiert für durch KI-Agenten erstellte `.md` (Markdown)-Dateien!

## Features

* **Ein-Klick Multi-File Auto-Fix:** Führt `editor.action.fixAll`, ESLint-Autofix (`eslint.executeAutofix`) und `markdownlint.fixAll` (mehrstufig) auf allen offenen Dateien aus und speichert sie.
* **Entfernung unnötiger Typecasts:** Entfernt überflüssige Typ-Assertions, Typecasts und Typkonvertierungen (z. B. via `@typescript-eslint/no-unnecessary-type-assertion`, Biome, Roslyn `IDE0004`, Sonar `S1905`, Dart `unnecessary_cast`, Pyrefly `unnecessary-type-conversion` / `redundant-cast`, Ruff) sowie syntaktisch redundante Casts (wie verkettete `expr as T as T`, `<T><T>expr`, `x!!`, Python `bool(x)`, `str(x)`, `int(x)`, `float(x)`, `typing.cast(T, x)` oder redundante Literal-Casts bei bereits typisierten Variablen) automatisch bei jedem Durchlauf oder über einen eigenen Befehl.
* **Intelligente Markdown-Regelkorrektur:**
  * **MD040 (Unlabeled Code Blocks):** Erkennt automatisch unmarkierte Codeblöcke und ergänzt `text` (bei Ordner-/Baumstrukturen wie `├──`, `└──`) oder `bash` (bei Konsolenbefehlen wie `npm`, `git`, `docker`, `cd`).
  * **MD031 (Blanks around fences):** Stellt sicher, dass Codeblöcke vor und nach den Fences (` ``` `) von Leerzeilen umgeben sind.
  * **Gliederung bleibt erhalten:** Alle Überschriften-Korrekturen sind strukturerhaltend – ein Abschnitt wandert immer zusammen mit seinen Unterabschnitten und wechselt nie seinen übergeordneten Abschnitt. Überschriftentexte werden nicht verändert.
  * **MD001 (Heading Increments):** Schließt zu große Sprünge in der Überschriften-Hierarchie, indem jede Ebene aus dem Abschnittsbaum abgeleitet wird (z. B. `# A / ### B / #### C / ### D` $\rightarrow$ `# A / ## B / ### C / ## D`).
  * **Leere Überschriften:** Entfernt Überschriftenzeilen ohne Text (`####`). Doppelte Überschriftentitel (MD024) werden bewusst **nicht** umbenannt, da das Links und Anker brechen würde.
  * **MD033 (Inline HTML):** Erkennt nicht-standardmäßige HTML-Pseudo-Tags im Fließtext (z. B. `<undefined>`, `<T>`) und wandelt sie in Inline-Code-Spans (`` `<undefined>` ``) um.
  * **MD025 (Multiple Top-Level Headings):** Hat die erste `#`-Überschrift keine eigenen Unterabschnitte, gilt sie als Dokumenttitel und alle folgenden Abschnitte rücken samt Unterabschnitten eine Ebene tiefer. Andernfalls wird der Dateiname als neuer `# Titel` eingefügt und alle Abschnitte rücken eine Ebene tiefer, sodass die bisherigen H1 gleichrangig bleiben. Ist beides nicht möglich (kein Dateiname, Ebene tiefer als H6), bleibt die Warnung stehen.
  * **MD036 (Emphasis used as Heading):** Wird bewusst **nicht** automatisch behoben, da eine Umwandlung neue Gliederungsebenen erzeugen würde.
  * **MD060 (Table Column Style / Tabellenformatierung):** Richtet falsch ausgerichtete Markdown-Tabellen automatisch spaltenbündig aus (inkl. breiter Unicode-Zeichen wie Emojis) – auch wenn `markdownlint` im `aligned`-Stil selbst keinen Auto-Fix anbietet. Abschaltbar über `autoFixAll.markdown.alignTables`.
  * **Fehlende Top-Level-Überschrift:** Besitzt eine Datei keine `#`-Überschrift, wird der Dateiname (ohne Endung, erster Buchstabe groß) als `# Titel` an den Anfang gesetzt – gefolgt von einer Leerzeile.
* **Python: Identitätsvergleiche, die immer True/False ergeben:** Meldet ein Analyzer z.B. ``Identity comparison `False is True` is always False``, wird die betroffene Stelle PEP-8-konform umgeschrieben: `x is True` → `x`, `x is False` → `not x` (ebenso `is not True/False` und `True is x`). Es werden ausschließlich gemeldete Stellen angepasst – nicht pauschal jedes `is True` in der Datei.
  * Betroffene `assert a and b`-Zeilen werden zusätzlich in einzelne `assert`-Zeilen aufgeteilt, damit pytest bei Fehlschlägen den konkreten Teilausdruck anzeigt.
  * Abschaltbar über die Einstellungen `autoFixAll.python.fixIdentityComparisons` und `autoFixAll.python.splitAssertions`.
* **Python: Unnötige Typecasts & Typkonvertierungen:** Meldet ein Analyzer wie Pyrefly `Unnecessary 'bool()'/'str()'/'int()' call; argument is already of type ...` oder `redundant-cast`, werden die redundanten Aufrufe automatisch entfernt (z. B. `bool(user.is_admin)` $\rightarrow$ `user.is_admin`, `(int(x), int(y))` $\rightarrow$ `(x, y)`). Abschaltbar über `autoFixAll.python.removeUnnecessaryTypecasts`.
* **Spezielle KI-Format-Fixer für Coding-Agents:**
  * **JSON:** Entfernt automatisch ungültige Trailing-Commas (`[1, 2, 3,]` $\rightarrow$ `[1, 2, 3]`), repariert einfache Anführungszeichen in Keys/Strings (`'name'` $\rightarrow$ `"name"`) und bereinigt ungültige Inline-Kommentare.
  * **YAML:** Ersetzt unzulässige Tabs in der Einrückung durch 2 Leerzeichen und schneidet überflüssigen Trailing-Whitespace ab.
  * **Shell-Skripte (`.sh`, `.bash`):** Konvertiert Windows-CRLF-Zeilenumbrüche automatisch zu Linux-LF (verhindert den berüchtigten `\r: command not found`-Fehler in Containern/Linux) und rückt Shebang-Zeilen (`#!`) an Zeile 1.
  * **TOML (`pyproject.toml`, `Cargo.toml`):** Führt versehentlich von KIs doppelt angehängte Tabellen-Sektionen (wie doppelte `[project]` oder `[tool.ruff]`) sauber zusammen.
  * **SVG & XML:** Formatiert nicht geschlossene Void-Elemente (`<path ...>`, `<circle ...>` etc.) automatisch als selbstschließend (`<... />`).
  * **SQL:** Ergänzt fehlende abschließende Semikolons (`;`) an Statement-Enden.
* **Sicheres Undo-System:** Macht bei Bedarf den gesamten letzten Auto-Fix-Durchlauf über alle betroffenen Dateien hinweg mit einem Klick rückgängig.

### Package

Visual Studio Marketplace - [Auto Fix All Open](https://marketplace.visualstudio.com/items?itemName=DanielRoesch.auto-fix-all-open).

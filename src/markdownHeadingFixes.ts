/**
 * Strukturerhaltende Korrektur der Markdown-Überschriften-Hierarchie.
 *
 * Grundsatz: Die Gliederung eines Dokuments (welcher Abschnitt gehört zu welchem) darf sich
 * durch einen Auto-Fix nicht ändern. Deshalb werden Überschriften nie einzeln verschoben,
 * sondern immer zusammen mit allen Unterabschnitten:
 *
 * - MD001 (Heading Increments): Die Ebene jeder Überschrift wird aus ihrer Position im
 *   Abschnittsbaum abgeleitet (Ebene des Eltern-Abschnitts + 1). Lücken werden dadurch
 *   geschlossen, ohne dass ein Abschnitt seinen Eltern-Abschnitt wechselt.
 *   Beispiel: `# A / ### B / #### C / ### D` -> `# A / ## B / ### C / ## D`.
 * - MD025 (Multiple Top-Level Headings): Gibt es mehrere H1, wird nur dann eingegriffen,
 *   wenn das ohne Umhängen von Abschnitten möglich ist:
 *     a) Die erste H1 (bzw. ein `title:` im Front-Matter) hat keine eigenen Unterabschnitte
 *        -> sie ist der Dokumenttitel; alle folgenden Überschriften rücken samt Unterabschnitten
 *        eine Ebene tiefer.
 *     b) Sonst wird – falls ein Dateiname bekannt ist – ein `# Titel` aus dem Dateinamen
 *        eingefügt und alle Überschriften rücken eine Ebene tiefer (bisherige H1 bleiben
 *        untereinander gleichrangig).
 *     c) Ist beides nicht möglich (oder würde eine Überschrift tiefer als H6 rutschen),
 *        bleibt die Ebene unverändert und die Warnung bestehen.
 * - Fehlende Top-Level-Überschrift: Dateiname als `# Titel` am Anfang einfügen.
 *
 * Überschriftentexte werden nie verändert (keine Nummerierung doppelter Titel), und
 * hervorgehobene Zeilen werden nicht in Überschriften umgewandelt.
 *
 * Das Modul ist bewusst unabhängig von der VS Code API, damit es direkt getestet werden kann.
 */

interface HeadingInfo {
    /** Zeilenindex der ATX-Überschrift bzw. der Setext-Unterstreichung */
    line: number;
    /** Erste Textzeile (bei ATX identisch mit `line`) */
    textStart: number;
    level: number;
    kind: 'atx' | 'setext';
}

const ATX_HEADING = /^( {0,3})(#{1,6})([ \t]+.*)$/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const SETEXT_H1 = /^ {0,3}=+[ \t]*$/;
const SETEXT_H2 = /^ {0,3}-+[ \t]*$/;

/**
 * Ist die Zeile normaler Absatztext (kann also über einer Setext-Unterstreichung stehen)?
 */
function isParagraphLine(line: string): boolean {
    if (line.trim() === '') {
        return false;
    }
    if (/^( {4,}|\t)/.test(line)) {
        return false; // eingerückter Code
    }
    if (ATX_HEADING.test(line) || FENCE_OPEN.test(line)) {
        return false;
    }
    if (/^\s*([-*+]|\d+[.)])(\s|$)/.test(line)) {
        return false; // Listenelement
    }
    if (/^\s*>/.test(line) || /^\s*</.test(line)) {
        return false; // Blockquote / HTML
    }
    if (/(^|[^\\])\|/.test(line)) {
        return false; // Tabellenzeile
    }
    if (SETEXT_H1.test(line) || SETEXT_H2.test(line) || /^ {0,3}([-*_])( *\1){2,} *$/.test(line)) {
        return false; // Unterstreichung / Trennlinie
    }
    return true;
}

interface ScanResult {
    headings: HeadingInfo[];
    /** Index der schließenden Front-Matter-Zeile, -1 wenn kein Front-Matter vorhanden */
    frontMatterEnd: number;
    frontMatterTitle: boolean;
    /** Front-Matter beginnt, wird aber nie geschlossen */
    frontMatterUnclosed: boolean;
}

function scanHeadings(lines: string[]): ScanResult {
    const headings: HeadingInfo[] = [];
    let frontMatterEnd = -1;
    let frontMatterTitle = false;
    let start = 0;

    if (lines.length > 0 && lines[0].trim() === '---') {
        let closed = false;
        for (let i = 1; i < lines.length; i++) {
            const t = lines[i].trim();
            if (/^title\s*:/i.test(t)) {
                frontMatterTitle = true;
            }
            if (t === '---' || t === '...') {
                frontMatterEnd = i;
                closed = true;
                break;
            }
        }
        if (!closed) {
            return { headings, frontMatterEnd: -1, frontMatterTitle: false, frontMatterUnclosed: true };
        }
        start = frontMatterEnd + 1;
    }

    let fenceChar = '';
    let fenceLength = 0;

    for (let i = start; i < lines.length; i++) {
        const line = lines[i];

        if (fenceChar) {
            const close = new RegExp(`^ {0,3}${fenceChar === '`' ? '`' : '~'}{${fenceLength},}\\s*$`);
            if (close.test(line)) {
                fenceChar = '';
            }
            continue;
        }

        const fence = line.match(FENCE_OPEN);
        if (fence) {
            fenceChar = fence[1][0];
            fenceLength = fence[1].length;
            continue;
        }

        const atx = line.match(ATX_HEADING);
        if (atx) {
            headings.push({ line: i, textStart: i, level: atx[2].length, kind: 'atx' });
            continue;
        }

        const isH1Underline = SETEXT_H1.test(line);
        const isH2Underline = SETEXT_H2.test(line);
        if ((isH1Underline || isH2Underline) && i - 1 >= start && isParagraphLine(lines[i - 1])) {
            let textStart = i - 1;
            while (textStart - 1 >= start && isParagraphLine(lines[textStart - 1])) {
                textStart--;
            }
            headings.push({ line: i, textStart, level: isH1Underline ? 1 : 2, kind: 'setext' });
        }
    }

    return { headings, frontMatterEnd, frontMatterTitle, frontMatterUnclosed: false };
}

/**
 * Korrigiert die Überschriften-Hierarchie strukturerhaltend (siehe Moduldokumentation).
 *
 * @param lines Zeilen des Markdown-Dokuments (ohne Zeilenumbrüche)
 * @param headingTitle Titel aus dem Dateinamen; ohne ihn wird keine Überschrift eingefügt
 * @returns Neue Zeilenliste (die Eingabe wird nicht verändert)
 */
export function fixMarkdownHeadingStructure(lines: string[], headingTitle?: string): string[] {
    const scan = scanHeadings(lines);
    if (scan.frontMatterUnclosed) {
        return lines.slice();
    }

    const { headings, frontMatterTitle, frontMatterEnd } = scan;
    const firstH1 = headings.findIndex(h => h.level === 1);
    const h1Count = headings.filter(h => h.level === 1).length;
    const titleCount = h1Count + (frontMatterTitle ? 1 : 0);

    let insertTitle = false;
    let shiftFrom = Number.POSITIVE_INFINITY;

    if (titleCount === 0) {
        insertTitle = !!headingTitle;
    } else if (titleCount > 1) {
        if (frontMatterTitle) {
            // Der Front-Matter-Titel ist der Dokumenttitel; alle Überschriften liegen darunter.
            shiftFrom = 0;
        } else {
            const nextH1 = headings.findIndex((h, k) => k > firstH1 && h.level === 1);
            const firstH1HasChildren = nextH1 > firstH1 + 1;
            if (!firstH1HasChildren) {
                shiftFrom = firstH1 + 1;
            } else if (headingTitle) {
                insertTitle = true;
                shiftFrom = 0;
            }
        }

        // Tiefer als H6 geht nicht -> dann lieber nichts verschieben.
        if (headings.some((h, k) => k >= shiftFrom && h.level >= 6)) {
            shiftFrom = Number.POSITIVE_INFINITY;
            insertTitle = false;
        }
    }

    const titleAbove = insertTitle || frontMatterTitle;

    // MD001: Ebenen aus dem Abschnittsbaum ableiten (Eltern-Ebene + 1)
    const newLevels: number[] = [];
    const stack: { level: number; newLevel: number }[] = [];
    headings.forEach((h, k) => {
        const level = h.level + (k >= shiftFrom ? 1 : 0);
        while (stack.length > 0 && stack[stack.length - 1].level >= level) {
            stack.pop();
        }
        let newLevel: number;
        if (stack.length > 0) {
            newLevel = stack[stack.length - 1].newLevel + 1;
        } else if (level === 1) {
            newLevel = 1;
        } else if (titleAbove) {
            newLevel = 2;
        } else {
            newLevel = level;
        }
        stack.push({ level, newLevel });
        newLevels.push(newLevel);
    });

    const result = lines.slice();

    // Von hinten nach vorne anwenden, damit Zeilenindizes gültig bleiben
    for (let k = headings.length - 1; k >= 0; k--) {
        const h = headings[k];
        const newLevel = newLevels[k];
        if (newLevel === h.level) {
            continue;
        }

        if (h.kind === 'atx') {
            result[h.line] = result[h.line].replace(ATX_HEADING, (_m, indent, _hashes, rest) => `${indent}${'#'.repeat(newLevel)}${rest}`);
        } else if (newLevel <= 2) {
            const underline = result[h.line];
            const marker = newLevel === 1 ? '=' : '-';
            result[h.line] = underline.replace(/[=-]/g, marker);
        } else {
            // Setext kennt nur H1/H2 -> in ATX-Überschrift umwandeln
            const text = result.slice(h.textStart, h.line).map(l => l.trim()).join(' ');
            result.splice(h.textStart, h.line - h.textStart + 1, `${'#'.repeat(newLevel)} ${text}`);
        }
    }

    if (insertTitle && headingTitle) {
        const head = result.slice(0, frontMatterEnd + 1);
        const rest = result.slice(frontMatterEnd + 1);
        while (rest.length > 0 && rest[0].trim() === '') {
            rest.shift();
        }
        return [...head, `# ${headingTitle}`, '', ...rest];
    }

    return result;
}

/**
 * Automatische Formatierung von Markdown-Tabellen (insbesondere für markdownlint MD060 / table-column-style).
 *
 * `davidanson.vscode-markdownlint` liefert für `MD060` im Stil `"aligned"` keinen automatischen
 * Fix (`fixInfo` fehlt), sodass `markdownlint.fixAll` bei falsch ausgerichteten Spalten nichts behebt.
 * Dieses Modul berechnet die visuelle Anzeigebreite pro Zelle (inkl. Emojis wie 🐍 und
 * Unicode-Symbolen wie ↔) und richtet alle Spalten sauber aus.
 *
 * Dieses Modul ist bewusst unabhängig von der VS-Code-API (reine Textverarbeitung),
 * damit es isoliert getestet werden kann.
 */

export type MarkdownTableStyle = 'aligned' | 'compact' | 'tight';

export interface MarkdownTableDiagnosticTarget {
    line: number;
    style?: MarkdownTableStyle;
}

type ColumnAlignment = 'none' | 'left' | 'right' | 'center';

interface ParsedRow {
    prefix: string;
    trimmedBody: string;
    cells: string[];
    hasLeadingPipe: boolean;
    hasTrailingPipe: boolean;
}

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Erkennt Diagnose-Meldungen für `MD060` / `table-column-style`.
 */
export function isMarkdownTableStyleDiagnostic(diag: { message: string; code?: unknown }): boolean {
    const codeStr = typeof diag.code === 'object' && diag.code !== null
        ? String((diag.code as { value?: unknown }).value ?? '')
        : String(diag.code ?? '');
    const lowerCode = codeStr.toLowerCase();
    const lowerMsg = diag.message.toLowerCase();

    if (lowerCode.includes('md060') || lowerCode.includes('table-column-style')) {
        return true;
    }

    return (
        lowerMsg.includes('md060') ||
        lowerMsg.includes('table-column-style') ||
        lowerMsg.includes('table pipe does not align') ||
        lowerMsg.includes('table pipe has')
    );
}

/**
 * Ermittelt den erwarteten Tabellenstil aus der Diagnose-Meldung von markdownlint MD060.
 */
export function extractTableStyleFromDiagnostic(message: string): MarkdownTableStyle {
    if (/for style\s+"compact"/i.test(message)) {
        return 'compact';
    }
    if (/for style\s+"tight"/i.test(message)) {
        return 'tight';
    }
    return 'aligned';
}

/**
 * Prüft, ob ein Unicode-Codepoint (nicht-Emoji) als Ostasiatisch Breit/Vollbreit (Breite 2) gilt.
 * Entspricht `string-width` mit `ambiguousIsNarrow: true` (Symbole wie ↔, →, —, …, „, “ haben Breite 1).
 */
function isFullwidthCodePoint(cp: number): boolean {
    return (
        (cp >= 0x1100 && cp <= 0x115f) ||
        cp === 0x2329 ||
        cp === 0x232a ||
        (cp >= 0x2e80 && cp <= 0x303e) ||
        (cp >= 0x3040 && cp <= 0xa4cf) ||
        (cp >= 0xac00 && cp <= 0xd7a3) ||
        (cp >= 0xf900 && cp <= 0xfaff) ||
        (cp >= 0xfe10 && cp <= 0xfe19) ||
        (cp >= 0xfe30 && cp <= 0xfe6f) ||
        (cp >= 0xff01 && cp <= 0xff60) ||
        (cp >= 0xffe0 && cp <= 0xffe6) ||
        (cp >= 0x20000 && cp <= 0x3fffd)
    );
}

/**
 * Berechnet die visuelle Monospace-Spaltenbreite eines Strings (kompatibel zu markdownlint / string-width).
 */
export function getDisplayWidth(text: string): number {
    if (text.length === 0) {
        return 0;
    }
    if (/^[\u0020-\u007E]*$/.test(text)) {
        return text.length;
    }

    let width = 0;
    for (const { segment } of graphemeSegmenter.segment(text)) {
        if (/^[\p{Default_Ignorable_Code_Point}\p{Control}\p{Mark}]+$/u.test(segment)) {
            continue;
        }

        const isEmojiPresentation =
            (/\p{Emoji_Presentation}/u.test(segment) && !segment.includes('\uFE0E')) ||
            (/\p{Extended_Pictographic}/u.test(segment) && segment.includes('\uFE0F')) ||
            /^\p{Regional_Indicator}{2}$/u.test(segment);

        if (isEmojiPresentation) {
            width += 2;
            continue;
        }

        const cp = segment.codePointAt(0);
        if (cp !== undefined && isFullwidthCodePoint(cp)) {
            width += 2;
            continue;
        }

        width += 1;
    }

    return width;
}

/**
 * Findet alle Indizes nicht-maskierter `|`-Zeichen (gerade Anzahl führender Backslashes).
 */
function findUnescapedPipeIndices(line: string): number[] {
    const indices: number[] = [];
    for (let i = 0; i < line.length; i++) {
        if (line[i] === '|') {
            let backslashes = 0;
            let j = i - 1;
            while (j >= 0 && line[j] === '\\') {
                backslashes++;
                j--;
            }
            if (backslashes % 2 === 0) {
                indices.push(i);
            }
        }
    }
    return indices;
}

function splitPrefix(line: string): { prefix: string; body: string; blockquoteDepth: number } {
    const match = line.match(/^(\s*(?:>\s*)*)(.*)$/);
    const prefix = match ? match[1] : '';
    const body = match ? match[2] : line;
    let blockquoteDepth = 0;
    for (let i = 0; i < prefix.length; i++) {
        if (prefix[i] === '>') {
            blockquoteDepth++;
        }
    }
    return { prefix, body, blockquoteDepth };
}

function splitTableRow(rawLine: string): ParsedRow {
    const { prefix, body } = splitPrefix(rawLine);
    const trimmedBody = body.trim();
    const pipeIndices = findUnescapedPipeIndices(trimmedBody);

    const hasLeadingPipe = pipeIndices.length > 0 && pipeIndices[0] === 0;
    const hasTrailingPipe = pipeIndices.length > 0 && pipeIndices[pipeIndices.length - 1] === trimmedBody.length - 1;

    const tokens: string[] = [];
    let lastStart = 0;
    for (const idx of pipeIndices) {
        tokens.push(trimmedBody.slice(lastStart, idx));
        lastStart = idx + 1;
    }
    tokens.push(trimmedBody.slice(lastStart));

    if (hasLeadingPipe) {
        tokens.shift();
    }
    if (hasTrailingPipe && tokens.length > 0) {
        tokens.pop();
    }

    return {
        prefix,
        trimmedBody,
        cells: tokens.map(t => t.trim()),
        hasLeadingPipe,
        hasTrailingPipe
    };
}

function isDelimiterRowBody(body: string): boolean {
    const trimmed = body.trim();
    const pipes = findUnescapedPipeIndices(trimmed);
    if (pipes.length === 0) {
        return false;
    }
    const parsed = splitTableRow(body);
    return parsed.cells.length > 0 && parsed.cells.every(cell => /^:?-+:?$/.test(cell));
}

function getColumnAlignment(delimCell: string): ColumnAlignment {
    const startsColon = delimCell.startsWith(':');
    const endsColon = delimCell.endsWith(':');
    if (startsColon && endsColon) {
        return 'center';
    }
    if (startsColon) {
        return 'left';
    }
    if (endsColon) {
        return 'right';
    }
    return 'none';
}

function isValidAlignedTable(rawLines: string[]): boolean {
    if (rawLines.length < 2) {
        return true;
    }

    const headerPipes = findUnescapedPipeIndices(rawLines[0]);
    if (headerPipes.length === 0) {
        return false;
    }
    const expectedCols = headerPipes.map(idx => getDisplayWidth(rawLines[0].slice(0, idx)));

    for (let r = 1; r < rawLines.length; r++) {
        const pipes = findUnescapedPipeIndices(rawLines[r]);
        if (pipes.length !== expectedCols.length) {
            return false;
        }
        for (let c = 0; c < pipes.length; c++) {
            if (getDisplayWidth(rawLines[r].slice(0, pipes[c])) !== expectedCols[c]) {
                return false;
            }
        }
    }

    return true;
}

function isValidCompactTable(rawLines: string[]): boolean {
    for (const rawLine of rawLines) {
        const trimmedBody = splitPrefix(rawLine).body.trim();
        const pipes = findUnescapedPipeIndices(trimmedBody);
        if (pipes.length === 0) {
            return false;
        }
        const pipeSet = new Set(pipes);

        for (const p of pipes) {
            if (p > 0) {
                if (trimmedBody[p - 1] !== ' ') {
                    return false;
                }
                const beforeSpaceIsPipe = p - 2 >= 0 && pipeSet.has(p - 2);
                if (!beforeSpaceIsPipe && p - 2 >= 0 && trimmedBody[p - 2] === ' ') {
                    return false;
                }
            }
            if (p < trimmedBody.length - 1) {
                if (trimmedBody[p + 1] !== ' ') {
                    return false;
                }
                const afterSpaceIsPipe = p + 2 < trimmedBody.length && pipeSet.has(p + 2);
                if (!afterSpaceIsPipe && p + 2 < trimmedBody.length && trimmedBody[p + 2] === ' ') {
                    return false;
                }
            }
        }
    }

    return true;
}

function isValidTightTable(rawLines: string[]): boolean {
    for (const rawLine of rawLines) {
        const trimmedBody = splitPrefix(rawLine).body.trim();
        const pipes = findUnescapedPipeIndices(trimmedBody);
        if (pipes.length === 0) {
            return false;
        }

        for (const p of pipes) {
            if (p > 0 && /\s/.test(trimmedBody[p - 1])) {
                return false;
            }
            if (p < trimmedBody.length - 1 && /\s/.test(trimmedBody[p + 1])) {
                return false;
            }
        }
    }

    return true;
}

function formatAlignedCell(cell: string, targetWidth: number, alignment: ColumnAlignment): string {
    const pad = Math.max(0, targetWidth - getDisplayWidth(cell));
    if (alignment === 'right') {
        return ' '.repeat(pad) + cell;
    }
    if (alignment === 'center') {
        const leftPad = Math.floor(pad / 2);
        const rightPad = pad - leftPad;
        return ' '.repeat(leftPad) + cell + ' '.repeat(rightPad);
    }
    return cell + ' '.repeat(pad);
}

function formatAlignedDelimiterCell(targetWidth: number, alignment: ColumnAlignment): string {
    if (alignment === 'left') {
        return ':' + '-'.repeat(Math.max(2, targetWidth - 1));
    }
    if (alignment === 'right') {
        return '-'.repeat(Math.max(2, targetWidth - 1)) + ':';
    }
    if (alignment === 'center') {
        return ':' + '-'.repeat(Math.max(1, targetWidth - 2)) + ':';
    }
    return '-'.repeat(Math.max(3, targetWidth));
}

function formatCompactOrTightDelimiterCell(alignment: ColumnAlignment): string {
    if (alignment === 'left') {
        return ':---';
    }
    if (alignment === 'right') {
        return '---:';
    }
    if (alignment === 'center') {
        return ':---:';
    }
    return '---';
}

function formatRowCompact(
    prefix: string,
    cells: string[],
    hasLeadingPipe: boolean,
    hasTrailingPipe: boolean
): string {
    let out = prefix;
    for (let c = 0; c < cells.length; c++) {
        if (c === 0) {
            if (hasLeadingPipe) {
                out += '|';
            }
        } else {
            out += '|';
        }

        const cell = cells[c];
        const hasLeftPipe = c > 0 || hasLeadingPipe;
        const hasRightPipe = c < cells.length - 1 || hasTrailingPipe;

        if (cell.length === 0) {
            if (hasLeftPipe || hasRightPipe) {
                out += ' ';
            }
        } else {
            out += (hasLeftPipe ? ' ' : '') + cell + (hasRightPipe ? ' ' : '');
        }
    }
    if (hasTrailingPipe) {
        out += '|';
    }
    return out;
}

function formatTableBlock(rawLines: string[], style: MarkdownTableStyle): string[] {
    const parsedRows = rawLines.map(splitTableRow);
    const headerRow = parsedRows[0];
    const delimRow = parsedRows[1];
    const bodyRows = parsedRows.slice(2);

    const prefix = headerRow.prefix;
    const hasLeadingPipe = headerRow.hasLeadingPipe;
    const hasTrailingPipe = headerRow.hasTrailingPipe;

    const colCount = Math.max(
        headerRow.cells.length,
        delimRow.cells.length,
        ...bodyRows.map(r => r.cells.length)
    );

    const alignments: ColumnAlignment[] = [];
    for (let c = 0; c < colCount; c++) {
        alignments.push(c < delimRow.cells.length ? getColumnAlignment(delimRow.cells[c]) : 'none');
    }

    const paddedHeader = Array.from({ length: colCount }, (_, c) => headerRow.cells[c] ?? '');
    const paddedBody = bodyRows.map(row => Array.from({ length: colCount }, (_, c) => row.cells[c] ?? ''));

    if (style === 'compact') {
        const delimCells = alignments.map(formatCompactOrTightDelimiterCell);
        return [
            formatRowCompact(prefix, paddedHeader, hasLeadingPipe, hasTrailingPipe),
            formatRowCompact(prefix, delimCells, hasLeadingPipe, hasTrailingPipe),
            ...paddedBody.map(cells => formatRowCompact(prefix, cells, hasLeadingPipe, hasTrailingPipe))
        ];
    }

    if (style === 'tight') {
        const wrapTight = (cells: string[]) =>
            prefix + (hasLeadingPipe ? '|' : '') + cells.join('|') + (hasTrailingPipe ? '|' : '');
        const delimCells = alignments.map(formatCompactOrTightDelimiterCell);
        return [
            wrapTight(paddedHeader),
            wrapTight(delimCells),
            ...paddedBody.map(wrapTight)
        ];
    }

    // Standard: 'aligned'
    const colWidths: number[] = [];
    for (let c = 0; c < colCount; c++) {
        let maxW = Math.max(3, getDisplayWidth(paddedHeader[c]));
        for (const row of paddedBody) {
            const w = getDisplayWidth(row[c]);
            if (w > maxW) {
                maxW = w;
            }
        }
        colWidths.push(maxW);
    }

    const wrapAligned = (cells: string[]) =>
        prefix + (hasLeadingPipe ? '| ' : '') + cells.join(' | ') + (hasTrailingPipe ? ' |' : '');

    const formattedHeader = paddedHeader.map((cell, c) => formatAlignedCell(cell, colWidths[c], alignments[c]));
    const formattedDelim = colWidths.map((w, c) => formatAlignedDelimiterCell(w, alignments[c]));
    const formattedBody = paddedBody.map(row =>
        row.map((cell, c) => formatAlignedCell(cell, colWidths[c], alignments[c]))
    );

    return [
        wrapAligned(formattedHeader),
        wrapAligned(formattedDelim),
        ...formattedBody.map(wrapAligned)
    ];
}

function chooseStyleForTable(
    rawLines: string[],
    startLine: number,
    endLine: number,
    targets: MarkdownTableDiagnosticTarget[]
): MarkdownTableStyle | null {
    const matching = targets.filter(t => t.line >= startLine && t.line <= endLine);
    if (matching.length > 0) {
        if (matching.some(t => t.style === 'compact')) {
            return 'compact';
        }
        if (matching.some(t => t.style === 'tight')) {
            return 'tight';
        }
        return 'aligned';
    }

    if (isValidAlignedTable(rawLines) || isValidCompactTable(rawLines) || isValidTightTable(rawLines)) {
        return null;
    }

    return 'aligned';
}

/**
 * Formatiert alle Markdown-Tabellen im übergebenen Dokumenttext.
 * Tabellen innerhalb von YAML-Frontmatter oder Fenced-Codeblöcken werden übersprungen.
 */
export function formatMarkdownTablesInText(
    markdownText: string,
    targets: MarkdownTableDiagnosticTarget[] = []
): { text: string; fixedCount: number } {
    const lineBreak = markdownText.includes('\r\n') ? '\r\n' : '\n';
    const lines = markdownText.split(/\r?\n/);

    let inYamlFrontMatter = false;
    let inCodeBlock = false;
    let currentFenceChar = '';
    let currentFenceLength = 0;

    let fixedCount = 0;
    const output: string[] = [];

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (i === 0 && line.trim() === '---') {
            inYamlFrontMatter = true;
            output.push(line);
            continue;
        }
        if (inYamlFrontMatter) {
            if (line.trim() === '---' || line.trim() === '...') {
                inYamlFrontMatter = false;
            }
            output.push(line);
            continue;
        }

        if (!inCodeBlock) {
            const openMatch = line.match(/^(\s*)(`{3,}|~{3,})(.*)$/);
            if (openMatch) {
                inCodeBlock = true;
                currentFenceChar = openMatch[2][0];
                currentFenceLength = openMatch[2].length;
                output.push(line);
                continue;
            }
        } else {
            const closeRegex = new RegExp(`^\\s*${currentFenceChar}{${currentFenceLength},}\\s*$`);
            if (closeRegex.test(line)) {
                inCodeBlock = false;
            }
            output.push(line);
            continue;
        }

        const headerInfo = splitPrefix(line);
        if (findUnescapedPipeIndices(headerInfo.body).length > 0 && i + 1 < lines.length) {
            const delimInfo = splitPrefix(lines[i + 1]);
            if (
                delimInfo.blockquoteDepth === headerInfo.blockquoteDepth &&
                isDelimiterRowBody(delimInfo.body)
            ) {
                let endLine = i + 1;
                while (endLine + 1 < lines.length) {
                    const nextInfo = splitPrefix(lines[endLine + 1]);
                    if (
                        nextInfo.blockquoteDepth !== headerInfo.blockquoteDepth ||
                        nextInfo.body.trim().length === 0 ||
                        findUnescapedPipeIndices(nextInfo.body).length === 0
                    ) {
                        break;
                    }
                    endLine++;
                }

                const tableLines = lines.slice(i, endLine + 1);
                const targetStyle = chooseStyleForTable(tableLines, i, endLine, targets);

                if (targetStyle !== null) {
                    const formatted = formatTableBlock(tableLines, targetStyle);
                    const changed = formatted.some((formattedLine, idx) => formattedLine !== tableLines[idx]);
                    if (changed) {
                        fixedCount++;
                    }
                    output.push(...formatted);
                } else {
                    output.push(...tableLines);
                }

                i = endLine;
                continue;
            }
        }

        output.push(line);
    }

    return {
        text: output.join(lineBreak),
        fixedCount
    };
}

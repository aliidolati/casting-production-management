/* Each record belongs to exactly one actual casting month. Month 0 is last Esfand. */
const RtStatistics = (() => {
    function group(pieces, year) {
        const rows = new Map();
        const seen = new Set();
        for (const piece of pieces) {
            if (seen.has(piece.pieceId)) continue;
            const [jy, jm] = gregorianToJalali(...piece.castingDate.split("-").map(Number));
            const month = (jy - year) * 12 + jm;
            if (month < 0 || month > 12) continue;
            seen.add(piece.pieceId);
            if (!rows.has(piece.definitionId)) {
                rows.set(piece.definitionId, {
                    id: piece.definitionId, number: piece.rowNum, name: piece.pieceName,
                    months: Array.from({ length: 13 }, () => [])
                });
            }
            rows.get(piece.definitionId).months[month].push(piece);
        }
        return [...rows.values()].filter(row => row.months.slice(1).some(bucket => bucket.length));
    }

    function rate(count, total) {
        return total ? count * 100 / total : null;
    }

    function summarize(pieces, types = [], status = "") {
        const selected = new Set(types);
        const byType = new Map();
        const affected = [], repeated = [];
        let pending = 0, clean = 0;
        for (const piece of pieces) {
            if (!piece.reported) { pending++; continue; }
            if (!piece.findings.length) clean++;
            const matches = piece.findings.filter(f => (!status || f.status === status)
                && (!selected.size || selected.has(f.type)));
            if (!matches.length) continue;
            affected.push(piece);
            if (matches.some(f => f.repeated)) repeated.push(piece);
            for (const type of new Set(matches.map(f => f.type))) {
                if (!byType.has(type)) byType.set(type, []);
                byType.get(type).push(piece);
            }
        }
        const total = pieces.length;
        const series = [...(selected.size ? selected : byType.keys())].map(type => {
            const members = byType.get(type) || [];
            return { type, members, count: members.length, percent: rate(members.length, total) };
        }).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type, "fa"));
        return { total, pending, clean, affected, repeated, percent: rate(affected.length, total), series };
    }
    return { group, summarize, rate };
})();

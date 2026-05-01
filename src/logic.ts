export type Cell = {
  row: number;
  col: number;
};

export type Literal = {
  symbol: string;
  negated: boolean;
};

export type Clause = Literal[];

export type QueryResult = {
  proven: boolean;
  steps: number;
  derivedClauses: number;
};

export type SafetyProof = {
  safe: boolean;
  pitFree: boolean;
  wumpusFree: boolean;
  steps: number;
};

const keyOfLiteral = (literal: Literal) =>
  `${literal.negated ? "~" : ""}${literal.symbol}`;

export const cellId = (cell: Cell) => `${cell.row}_${cell.col}`;

export const symbolFor = (kind: "P" | "W" | "B" | "S", cell: Cell) =>
  `${kind}_${cellId(cell)}`;

export const lit = (symbol: string, negated = false): Literal => ({
  symbol,
  negated,
});

export const negate = (literal: Literal): Literal => ({
  symbol: literal.symbol,
  negated: !literal.negated,
});

export const formatLiteral = (literal: Literal) =>
  `${literal.negated ? "¬" : ""}${literal.symbol}`;

export const formatClause = (clause: Clause) =>
  clause.length === 0 ? "□" : clause.map(formatLiteral).join(" ∨ ");

export const sameCell = (a: Cell, b: Cell) => a.row === b.row && a.col === b.col;

export const cellKey = (cell: Cell) => `${cell.row},${cell.col}`;

export function inBounds(cell: Cell, rows: number, cols: number) {
  return cell.row >= 0 && cell.row < rows && cell.col >= 0 && cell.col < cols;
}

export function adjacentCells(cell: Cell, rows: number, cols: number): Cell[] {
  return [
    { row: cell.row - 1, col: cell.col },
    { row: cell.row + 1, col: cell.col },
    { row: cell.row, col: cell.col - 1 },
    { row: cell.row, col: cell.col + 1 },
  ].filter((candidate) => inBounds(candidate, rows, cols));
}

function normalizeClause(clause: Clause): Clause | null {
  const bySymbol = new Map<string, Literal>();

  for (const literal of clause) {
    const existing = bySymbol.get(literal.symbol);

    if (existing && existing.negated !== literal.negated) {
      return null;
    }

    bySymbol.set(literal.symbol, literal);
  }

  return [...bySymbol.values()].sort((a, b) =>
    keyOfLiteral(a).localeCompare(keyOfLiteral(b)),
  );
}

function clauseKey(clause: Clause) {
  return clause.map(keyOfLiteral).join("|");
}

function negateQuery(query: Literal[]): Clause[] {
  return query.map((literal) => [negate(literal)]);
}

function resolveClauses(a: Clause, b: Clause): Clause[] {
  const resolvents: Clause[] = [];

  for (const left of a) {
    for (const right of b) {
      if (left.symbol !== right.symbol || left.negated === right.negated) {
        continue;
      }

      const merged = [
        ...a.filter((candidate) => candidate !== left),
        ...b.filter((candidate) => candidate !== right),
      ];
      const normalized = normalizeClause(merged);

      if (normalized) {
        resolvents.push(normalized);
      }
    }
  }

  return resolvents;
}

export class KnowledgeBase {
  private clausesByKey = new Map<string, Clause>();

  tell(clause: Clause) {
    const normalized = normalizeClause(clause);

    if (!normalized) {
      return;
    }

    this.clausesByKey.set(clauseKey(normalized), normalized);
  }

  tellMany(clauses: Clause[]) {
    clauses.forEach((clause) => this.tell(clause));
  }

  get clauses() {
    return [...this.clausesByKey.values()];
  }

  tellPerceptRule(
    perceptSymbol: string,
    hazardSymbols: string[],
    perceptPresent: boolean,
  ) {
    this.tell([lit(perceptSymbol, !perceptPresent)]);

    if (hazardSymbols.length === 0) {
      return;
    }

    // percept => one adjacent hazard
    this.tell([lit(perceptSymbol, true), ...hazardSymbols.map((symbol) => lit(symbol))]);

    // each adjacent hazard => percept
    hazardSymbols.forEach((symbol) => {
      this.tell([lit(symbol, true), lit(perceptSymbol)]);
    });
  }

  askByRefutation(query: Literal[], maxSteps = 3000): QueryResult {
    const kbClauses = this.clauses;
    const supportClauses = negateQuery(query);
    const clauses = new Map<string, Clause>();
    const supportQueue: Clause[] = [];
    let steps = 0;

    for (const clause of kbClauses) {
      const normalized = normalizeClause(clause);

      if (!normalized) {
        continue;
      }

      clauses.set(clauseKey(normalized), normalized);
    }

    for (const clause of supportClauses) {
      const normalized = normalizeClause(clause);

      if (!normalized) {
        continue;
      }

      const key = clauseKey(normalized);
      clauses.set(key, normalized);
      supportQueue.push(normalized);
    }

    while (supportQueue.length > 0 && steps < maxSteps) {
      const current = supportQueue.shift()!;
      const snapshot = [...clauses.values()];

      for (const candidate of snapshot) {
        if (clauseKey(candidate) === clauseKey(current)) {
          continue;
        }

        const resolvents = resolveClauses(current, candidate);
        steps += 1;

        for (const resolvent of resolvents) {
          if (resolvent.length === 0) {
            return {
              proven: true,
              steps,
              derivedClauses: clauses.size,
            };
          }

          const key = clauseKey(resolvent);
          if (!clauses.has(key)) {
            clauses.set(key, resolvent);
            const isPerceptUnit =
              resolvent.length === 1 &&
              (resolvent[0].symbol.startsWith("B_") ||
                resolvent[0].symbol.startsWith("S_"));

            if (isPerceptUnit) {
              supportQueue.unshift(resolvent);
            } else {
              supportQueue.push(resolvent);
            }
          }
        }

        if (steps >= maxSteps) {
          return {
            proven: false,
            steps,
            derivedClauses: clauses.size,
          };
        }
      }
    }

    return {
      proven: false,
      steps,
      derivedClauses: clauses.size,
    };
  }
}

export function buildInitialKb(rows: number, cols: number, start: Cell) {
  const kb = new KnowledgeBase();
  const allCells = Array.from({ length: rows * cols }, (_, index) => ({
    row: Math.floor(index / cols),
    col: index % cols,
  }));

  allCells.forEach((cell) => {
    const pit = symbolFor("P", cell);
    const wumpus = symbolFor("W", cell);

    kb.tell([lit(pit, true), lit(wumpus, true)]);
  });

  kb.tell([lit(symbolFor("P", start), true)]);
  kb.tell([lit(symbolFor("W", start), true)]);

  const wumpusSymbols = allCells
    .filter((cell) => !sameCell(cell, start))
    .map((cell) => symbolFor("W", cell));

  kb.tell(wumpusSymbols.map((symbol) => lit(symbol)));

  for (let i = 0; i < wumpusSymbols.length; i += 1) {
    for (let j = i + 1; j < wumpusSymbols.length; j += 1) {
      kb.tell([lit(wumpusSymbols[i], true), lit(wumpusSymbols[j], true)]);
    }
  }

  return kb;
}

export function askCellSafety(kb: KnowledgeBase, cell: Cell): SafetyProof {
  const pitProof = kb.askByRefutation([lit(symbolFor("P", cell), true)]);
  const wumpusProof = kb.askByRefutation([lit(symbolFor("W", cell), true)]);

  return {
    safe: pitProof.proven && wumpusProof.proven,
    pitFree: pitProof.proven,
    wumpusFree: wumpusProof.proven,
    steps: pitProof.steps + wumpusProof.steps,
  };
}

export function askHazard(kb: KnowledgeBase, kind: "P" | "W", cell: Cell) {
  return kb.askByRefutation([lit(symbolFor(kind, cell))]);
}

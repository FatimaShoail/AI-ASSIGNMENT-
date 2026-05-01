import {
  AlertTriangle,
  Bot,
  Brain,
  CheckCircle2,
  Flame,
  Footprints,
  Gauge,
  GitBranch,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wind,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Cell,
  KnowledgeBase,
  adjacentCells,
  askCellSafety,
  askHazard,
  buildInitialKb,
  cellKey,
  formatClause,
  sameCell,
  symbolFor,
  lit,
} from "./logic";

type HazardMap = {
  pits: Set<string>;
  wumpus: Cell;
};

type Percepts = {
  breeze: boolean;
  stench: boolean;
};

type CellFact = {
  safe: boolean;
  pitFree: boolean;
  wumpusFree: boolean;
  pitConfirmed: boolean;
  wumpusConfirmed: boolean;
};

type Episode = {
  rows: number;
  cols: number;
  hazards: HazardMap;
  kb: KnowledgeBase;
  agent: Cell;
  visited: Set<string>;
  path: Cell[];
  percepts: Percepts;
  totalInferenceSteps: number;
  facts: Map<string, CellFact>;
  status: "running" | "won" | "lost" | "stuck";
  message: string;
  log: string[];
};

const startCell = { row: 0, col: 0 };

const orderCells = (cells: Cell[]) =>
  [...cells].sort((a, b) => a.row - b.row || a.col - b.col);

function randomHazards(rows: number, cols: number): HazardMap {
  const cells = Array.from({ length: rows * cols }, (_, index) => ({
    row: Math.floor(index / cols),
    col: index % cols,
  })).filter((cell) => !sameCell(cell, startCell));

  const wumpus = cells[Math.floor(Math.random() * cells.length)];
  const pits = new Set<string>();
  const pitChance = Math.min(0.22, Math.max(0.12, 4 / (rows * cols)));

  cells.forEach((cell) => {
    if (!sameCell(cell, wumpus) && Math.random() < pitChance) {
      pits.add(cellKey(cell));
    }
  });

  return { pits, wumpus };
}

function readPercepts(cell: Cell, hazards: HazardMap, rows: number, cols: number): Percepts {
  const adjacent = adjacentCells(cell, rows, cols);

  return {
    breeze: adjacent.some((candidate) => hazards.pits.has(cellKey(candidate))),
    stench: adjacent.some((candidate) => sameCell(candidate, hazards.wumpus)),
  };
}

function tellObservation(
  kb: KnowledgeBase,
  cell: Cell,
  percepts: Percepts,
  rows: number,
  cols: number,
) {
  const adjacent = adjacentCells(cell, rows, cols);

  kb.tell([lit(symbolFor("P", cell), true)]);
  kb.tell([lit(symbolFor("W", cell), true)]);
  kb.tellPerceptRule(
    symbolFor("B", cell),
    adjacent.map((candidate) => symbolFor("P", candidate)),
    percepts.breeze,
  );
  kb.tellPerceptRule(
    symbolFor("S", cell),
    adjacent.map((candidate) => symbolFor("W", candidate)),
    percepts.stench,
  );
}

function inferFacts(
  kb: KnowledgeBase,
  rows: number,
  cols: number,
  visited: Set<string>,
  includeHazardProofs = true,
) {
  const facts = new Map<string, CellFact>();
  let steps = 0;
  const frontier = new Set<string>();

  visited.forEach((key) => {
    const [row, col] = key.split(",").map(Number);
    adjacentCells({ row, col }, rows, cols).forEach((cell) => {
      frontier.add(cellKey(cell));
    });
  });

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const cell = { row, col };
      const key = cellKey(cell);
      const wasVisited = visited.has(key);

      if (!wasVisited && !frontier.has(key)) {
        facts.set(key, {
          safe: false,
          pitFree: false,
          wumpusFree: false,
          pitConfirmed: false,
          wumpusConfirmed: false,
        });
        continue;
      }

      if (wasVisited) {
        facts.set(key, {
          safe: true,
          pitFree: true,
          wumpusFree: true,
          pitConfirmed: false,
          wumpusConfirmed: false,
        });
        continue;
      }

      const safety = askCellSafety(kb, cell);
      steps += safety.steps;

      let pitConfirmed = false;
      let wumpusConfirmed = false;

      if (includeHazardProofs && !safety.safe) {
        const pitProof = askHazard(kb, "P", cell);
        const wumpusProof = askHazard(kb, "W", cell);
        pitConfirmed = pitProof.proven;
        wumpusConfirmed = wumpusProof.proven;
        steps += pitProof.steps + wumpusProof.steps;
      }

      facts.set(key, {
        safe: safety.safe,
        pitFree: safety.pitFree,
        wumpusFree: safety.wumpusFree,
        pitConfirmed,
        wumpusConfirmed,
      });
    }
  }

  return { facts, steps };
}

function createEpisode(rows: number, cols: number): Episode {
  const hazards = randomHazards(rows, cols);
  const kb = buildInitialKb(rows, cols, startCell);
  const percepts = readPercepts(startCell, hazards, rows, cols);
  const visited = new Set([cellKey(startCell)]);

  tellObservation(kb, startCell, percepts, rows, cols);

  const inferred = inferFacts(kb, rows, cols, visited);

  return {
    rows,
    cols,
    hazards,
    kb,
    agent: startCell,
    visited,
    path: [startCell],
    percepts,
    totalInferenceSteps: inferred.steps,
    facts: inferred.facts,
    status: "running",
    message: "Episode started. The agent only knows facts derived from percepts.",
    log: [
      `TELL: start is safe, ${percepts.breeze ? "Breeze" : "No Breeze"}, ${
        percepts.stench ? "Stench" : "No Stench"
      } at (1,1).`,
    ],
  };
}

function findSafeFrontierMove(episode: Episode) {
  const adjacent = orderCells(adjacentCells(episode.agent, episode.rows, episode.cols));
  const proofs = adjacent.map((cell) => ({
    cell,
    visited: episode.visited.has(cellKey(cell)),
    proof: askCellSafety(episode.kb, cell),
  }));
  const steps = proofs.reduce((sum, item) => sum + item.proof.steps, 0);
  const direct = proofs.find((item) => item.proof.safe && !item.visited);

  if (direct) {
    return { move: direct.cell, steps, reason: "safe adjacent frontier" };
  }

  const safeVisitedBacktrack = proofs.find((item) => item.proof.safe && item.visited);

  return {
    move: safeVisitedBacktrack?.cell ?? null,
    steps,
    reason: safeVisitedBacktrack ? "backtracking through known safe cells" : "no provably safe move",
  };
}

function advanceEpisode(episode: Episode): Episode {
  if (episode.status !== "running") {
    return episode;
  }

  const decision = findSafeFrontierMove(episode);
  let totalInferenceSteps = episode.totalInferenceSteps + decision.steps;

  if (!decision.move) {
    const inferred = inferFacts(episode.kb, episode.rows, episode.cols, episode.visited);
    return {
      ...episode,
      totalInferenceSteps: totalInferenceSteps + inferred.steps,
      facts: inferred.facts,
      status: "stuck",
      message: "The KB cannot prove any adjacent cell safe, so the agent stops.",
      log: [
        `ASK: no adjacent cell produced a safety proof after ${decision.steps} resolution steps.`,
        ...episode.log,
      ].slice(0, 8),
    };
  }

  const newVisited = new Set(episode.visited);
  const newPath = [...episode.path, decision.move];
  const moveKey = cellKey(decision.move);
  const fellInPit = episode.hazards.pits.has(moveKey);
  const metWumpus = sameCell(decision.move, episode.hazards.wumpus);

  newVisited.add(moveKey);

  const percepts = readPercepts(decision.move, episode.hazards, episode.rows, episode.cols);
  tellObservation(episode.kb, decision.move, percepts, episode.rows, episode.cols);

  const inferred = inferFacts(episode.kb, episode.rows, episode.cols, newVisited);
  totalInferenceSteps += inferred.steps;

  const allNonHazardsVisited = episode.rows * episode.cols - episode.hazards.pits.size - 1;
  const status =
    fellInPit || metWumpus
      ? "lost"
      : newVisited.size >= allNonHazardsVisited
        ? "won"
        : "running";

  const location = `(${decision.move.row + 1},${decision.move.col + 1})`;
  const perceptText = [
    percepts.breeze ? "Breeze" : "No Breeze",
    percepts.stench ? "Stench" : "No Stench",
  ].join(", ");

  return {
    ...episode,
    agent: decision.move,
    visited: newVisited,
    path: newPath,
    percepts,
    totalInferenceSteps,
    facts: inferred.facts,
    status,
    message:
      status === "lost"
        ? "The agent entered a real hazard. The hidden map is now revealed."
        : status === "won"
          ? "All reachable non-hazard cells were visited with logical safety proofs."
          : `Moved to ${location} using ${decision.reason}.`,
    log: [
      `MOVE: ${location}; ${perceptText}; decision cost ${decision.steps} resolution steps.`,
      `TELL: ${percepts.breeze ? "B" : "¬B"}_${decision.move.row}_${decision.move.col}, ${
        percepts.stench ? "S" : "¬S"
      }_${decision.move.row}_${decision.move.col}.`,
      ...episode.log,
    ].slice(0, 8),
  };
}

function cellLabel(cell: Cell) {
  return `${cell.row + 1},${cell.col + 1}`;
}

export function App() {
  const [rows, setRows] = useState(5);
  const [cols, setCols] = useState(5);
  const [episode, setEpisode] = useState(() => createEpisode(5, 5));
  const [autoRun, setAutoRun] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!autoRun || episode.status !== "running") {
      if (timer.current) {
        window.clearInterval(timer.current);
        timer.current = null;
      }
      return;
    }

    timer.current = window.setInterval(() => {
      setEpisode((current) => advanceEpisode(current));
    }, 750);

    return () => {
      if (timer.current) {
        window.clearInterval(timer.current);
      }
    };
  }, [autoRun, episode.status]);

  const kbPreview = useMemo(
    () => episode.kb.clauses.slice(-8).map(formatClause).reverse(),
    [episode],
  );

  const reset = () => {
    setAutoRun(false);
    setEpisode(createEpisode(rows, cols));
  };

  const updateGrid = (nextRows: number, nextCols: number) => {
    setRows(nextRows);
    setCols(nextCols);
    setAutoRun(false);
    setEpisode(createEpisode(nextRows, nextCols));
  };

  return (
    <main className="app-shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Knowledge-Based Agent</p>
          <h1>Dynamic Wumpus Logic Agent</h1>
        </div>
        <div className={`status-pill status-${episode.status}`}>
          <Sparkles size={16} />
          {episode.status.toUpperCase()}
        </div>
      </section>

      <section className="workspace">
        <aside className="control-panel">
          <div className="panel-block">
            <h2>Episode Controls</h2>
            <label>
              Rows
              <input
                min={3}
                max={8}
                type="number"
                value={rows}
                onChange={(event) =>
                  updateGrid(
                    Math.min(8, Math.max(3, Number(event.target.value) || 3)),
                    cols,
                  )
                }
              />
            </label>
            <label>
              Columns
              <input
                min={3}
                max={8}
                type="number"
                value={cols}
                onChange={(event) =>
                  updateGrid(
                    rows,
                    Math.min(8, Math.max(3, Number(event.target.value) || 3)),
                  )
                }
              />
            </label>
            <div className="button-row">
              <button
                className="primary-button"
                onClick={() => setEpisode((current) => advanceEpisode(current))}
                disabled={episode.status !== "running"}
                title="Advance one logical move"
              >
                <Footprints size={17} />
                Step
              </button>
              <button
                onClick={() => setAutoRun((value) => !value)}
                disabled={episode.status !== "running"}
                title="Toggle automatic stepping"
              >
                <Play size={17} />
                {autoRun ? "Pause" : "Auto"}
              </button>
              <button onClick={reset} title="Start a new random episode">
                <RotateCcw size={17} />
                Reset
              </button>
            </div>
          </div>

          <div className="panel-block metrics">
            <h2>Metrics</h2>
            <Metric
              icon={<Gauge size={18} />}
              label="Resolution Steps"
              value={episode.totalInferenceSteps.toLocaleString()}
            />
            <Metric
              icon={<Brain size={18} />}
              label="CNF Clauses"
              value={episode.kb.clauses.length.toLocaleString()}
            />
            <Metric icon={<Bot size={18} />} label="Visited" value={episode.visited.size} />
          </div>

          <div className="panel-block percepts">
            <h2>Current Percepts</h2>
            <div className={episode.percepts.breeze ? "percept active" : "percept"}>
              <Wind size={18} />
              Breeze
            </div>
            <div className={episode.percepts.stench ? "percept active danger" : "percept"}>
              <Flame size={18} />
              Stench
            </div>
          </div>
        </aside>

        <section className="board-area">
          <div className="board-header">
            <div>
              <h2>Grid Visualization</h2>
              <p>{episode.message}</p>
            </div>
            <div className="legend">
              <span>
                <i className="legend-safe" /> Safe
              </span>
              <span>
                <i className="legend-unknown" /> Unknown
              </span>
              <span>
                <i className="legend-hazard" /> Confirmed Hazard
              </span>
            </div>
          </div>

          <div
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${episode.cols}, minmax(48px, 1fr))`,
            }}
          >
            {Array.from({ length: episode.rows * episode.cols }, (_, index) => {
              const cell = { row: Math.floor(index / episode.cols), col: index % episode.cols };
              const key = cellKey(cell);
              const fact = episode.facts.get(key);
              const isAgent = sameCell(cell, episode.agent);
              const wasVisited = episode.visited.has(key);
              const revealed = episode.status === "lost" || episode.status === "won";
              const realPit = episode.hazards.pits.has(key);
              const realWumpus = sameCell(cell, episode.hazards.wumpus);
              const confirmedHazard = fact?.pitConfirmed || fact?.wumpusConfirmed;
              const className = [
                "cell",
                fact?.safe || wasVisited ? "safe" : "unknown",
                confirmedHazard || (revealed && (realPit || realWumpus)) ? "hazard" : "",
                isAgent ? "agent" : "",
                wasVisited ? "visited" : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <div className={className} key={key}>
                  <span className="cell-coord">{cellLabel(cell)}</span>
                  {isAgent && <Bot className="agent-icon" size={24} />}
                  {!isAgent && confirmedHazard && (
                    <AlertTriangle className="hazard-icon" size={22} />
                  )}
                  {!isAgent && revealed && !confirmedHazard && realPit && <span>P</span>}
                  {!isAgent && revealed && !confirmedHazard && realWumpus && <span>W</span>}
                  {fact?.safe && !isAgent && !confirmedHazard && (
                    <CheckCircle2 className="safe-icon" size={20} />
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <aside className="logic-panel">
          <div className="panel-block">
            <h2>Latest CNF Clauses</h2>
            <div className="clause-list">
              {kbPreview.map((clause, index) => (
                <code key={`${clause}-${index}`}>{clause}</code>
              ))}
            </div>
          </div>

          <div className="panel-block">
            <h2>Agent Trace</h2>
            <div className="trace-list">
              {episode.log.map((item, index) => (
                <p key={`${item}-${index}`}>{item}</p>
              ))}
            </div>
          </div>

          <div className="panel-block proof-card">
            <ShieldCheck size={22} />
            <p>
              Before entering a new cell, the agent asks the KB to prove both ¬Pit and
              ¬Wumpus through resolution refutation.
            </p>
            <GitBranch size={22} />
          </div>
        </aside>
      </section>
    </main>
  );
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
}) {
  return (
    <div className="metric">
      <div>{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

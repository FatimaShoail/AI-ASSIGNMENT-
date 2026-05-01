# Dynamic Wumpus Logic Agent

A web-based Knowledge-Based Agent for a dynamic Wumpus World grid. The agent receives percepts as it moves, updates a propositional logic knowledge base, and uses automated resolution refutation to prove whether adjacent cells are safe before moving.

## Features

- Dynamic grid sizing from 3 x 3 up to 8 x 8.
- Random pits and one random Wumpus at the start of every episode.
- Breeze and stench percept generation from adjacent hazards.
- Propositional Logic KB with CNF clauses for:
  - `B_r_c <=> adjacent Pit`
  - `S_r_c <=> adjacent Wumpus`
  - visited cells are safe
  - exactly one Wumpus
- Resolution refutation engine that proves `not Pit` and `not Wumpus` before movement.
- Real-time visualization for safe, unknown, and confirmed hazard cells.
- Metrics dashboard showing resolution inference steps, KB clause count, current percepts, and visited cells.

## Tech Stack

- React
- TypeScript
- Vite
- Lucide React icons

## Run Locally

```bash
npm install
npm run dev
```

Open the local URL shown by Vite, usually `http://localhost:5173`.

## Build

```bash
npm run build
```

The production output is generated in `dist/`.

## Deploy to Vercel

1. Push this repository to GitHub.
2. Import the repository on Vercel.
3. Use the default Vite settings:
   - Build command: `npm run build`
   - Output directory: `dist`
4. Paste the deployed URL into the first page of `docs/REPORT.md` before exporting it as PDF.

## Suggested LinkedIn Post Text

I built a Dynamic Wumpus Logic Agent as a web app for my AI assignment. The agent explores a randomized Wumpus World grid using a propositional logic knowledge base, dynamic percepts, CNF rules, and resolution refutation to prove cell safety before moving.

The most interesting challenge was building the logic parser-style data model and resolution engine: every Breeze/Stench percept has to become clauses, and every movement decision becomes a proof attempt for `not Pit` and `not Wumpus`.

Tech used: React, TypeScript, Vite, and a custom CNF/resolution module.

## Repository Structure

```text
src/
  App.tsx       UI, episode state, percept updates, agent loop
  logic.ts      CNF clause model, KB, and resolution refutation
  styles.css    responsive visualization and dashboard styling
docs/
  REPORT.md     comprehensive assignment report draft
```

## Viva Notes

During demonstration, change rows/columns, click Reset to create a new random episode, and use Step/Auto to show that the agent receives new percepts and recomputes logical proofs during the episode.

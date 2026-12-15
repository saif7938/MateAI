# Mate AI

> **Assignment 3 (CSE325):** AI-augmented Workspace Search prototype – see [ASSIGNMENT3.md](ASSIGNMENT3.md) for setup, tests and evaluation.

Mate AI is a MERN study assistant that lets students upload notes and use Gemini-powered tools for chat, summaries, quizzes, flashcards, search, dashboard analytics, and results history.

## Project Structure

```text
mate_ai/
  Backend/   Express, MongoDB, auth, uploads, Gemini services, API routes
  Frontend/  React, Vite, frontend pages, components, styles
  .env       Local backend environment variables
```

## Run Locally

Install dependencies in both apps if needed:

```bash
npm --prefix Frontend install
npm --prefix Backend install
```

Start the backend:

```bash
npm run backend
```

Start the frontend in another terminal:

```bash
npm run client
```

Run the full health check:

```bash
npm run health
```

## Environment

Create `.env` in the project root using `.env.example` as a template. The backend reads this root `.env` file.

// Shared test helpers: the questions, read from disk (no network).
import { readFileSync } from 'node:fs';
export const root = new URL('../', import.meta.url);
export const readJSON = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));
export const questionsDoc = readJSON('site/data/questions.json');
export const questions = questionsDoc.questions;

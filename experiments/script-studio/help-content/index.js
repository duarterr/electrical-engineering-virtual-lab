// Reúne o conteúdo textual da ajuda (A linguagem e Tutoriais) e oferece a lista de exemplos executáveis.
import { LANGUAGE } from './language.js';
import { TUTORIALS } from './tutorials.js';

export const SECTIONS = [LANGUAGE, TUTORIALS];

/** Todos os blocos de código, com o tópico e a seção de origem. */
export function allExamples() {
  const list = [];
  for (const sec of SECTIONS) {
    for (const topic of sec.topics) {
      for (const b of topic.blocks) if (b.k === 'code') list.push({ ...b, topic: topic.id, section: sec.id });
    }
  }
  return list;
}

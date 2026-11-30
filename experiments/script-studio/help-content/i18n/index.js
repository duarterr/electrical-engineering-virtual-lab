// Traduções (en, es) do conteúdo da ajuda do Script Studio: descrições do registro, textos das formas, "A linguagem" e
// tutoriais. TRADUÇÃO AUTOMÁTICA, NÃO REVISADA por pessoa: a página de ajuda e a Command Window mostram esse aviso
// (locales.json, chave helpMachineNote). O pt-BR é o original (registro, help-forms.js, language.js, tutorials.js);
// aqui só há mapas por nome de função e por id de tópico, sem duplicar o registro nem o código dos exemplos.
import { DOCS as DOCS_EN, FORMS as FORMS_EN } from './docs-en.js';
import { DOCS as DOCS_ES, FORMS as FORMS_ES } from './docs-es.js';
import { LANGUAGE_EN, TUTORIALS_EN } from './content-en.js';
import { LANGUAGE_ES, TUTORIALS_ES } from './content-es.js';

/** Idiomas com conteúdo traduzido (todos automáticos, ainda sem revisão humana). */
export const HELP_TRANSLATED = Object.freeze(['en', 'es']);

export const HELP_I18N = Object.freeze({
  en: { docs: DOCS_EN, forms: FORMS_EN, sections: { 'sec-language': LANGUAGE_EN, 'sec-tutorials': TUTORIALS_EN } },
  es: { docs: DOCS_ES, forms: FORMS_ES, sections: { 'sec-language': LANGUAGE_ES, 'sec-tutorials': TUTORIALS_ES } },
});

/** Idioma do conteúdo da ajuda ('pt-BR' | 'en' | 'es') a partir de um código qualquer. */
export function helpLang(lang) {
  const b = String(lang || '').toLowerCase().slice(0, 2);
  return b === 'en' ? 'en' : b === 'es' ? 'es' : 'pt-BR';
}

/** Verdadeiro se o conteúdo do idioma é tradução automática ainda não revisada (en e es). */
export const isMachineTranslated = (lang) => helpLang(lang) !== 'pt-BR';

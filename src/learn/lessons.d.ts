/** Índice do curso, montado pelo vite.config.ts a partir de content/lessons. */
declare module 'virtual:lessons' {
  const index: import('./types').LessonInfo[];
  export default index;
}

/** Endereços das partes pesadas do app (motor, problemas, aberturas dos bots). */
declare module 'virtual:heavy' {
  const files: string[];
  export default files;
}

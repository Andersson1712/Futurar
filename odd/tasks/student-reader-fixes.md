# Student reader and wizard fixes

Objective: fix the story wizard dedication step, propose the book reader experience, and simplify library/reader actions plus narration voice behaviour.
Branch: feat/student-reader-fixes. Tests: typecheck, vitest, build, check:supabase.

## Specs
- S1 "al crear un cuento en el 5 paso es decir despues de escoger el diseño de las imagenes me abre un modal en el cual me pide configurar tamaño de cuento y otras cosas y eso esta incorrecto por que eso ya lo tiene cada estudiante en sus configuraciones personales lo que deberia solo es preguntar si la creacion lleva dedicatoria o no, sino lleva pasa a la creacion del cuento pero si lleva ahora le debe listar los contactos que tiene guardados el estudiante para hacerle la dedicatoria"
- S2 "utiliza gentle desing para que me des dos propuestas para que cuando entre a leer un cuento o lo seleccione me mande a una vista nueva pero donde el cuento sea como un libro y mientras el sistema nos lee el cuento nos marque en la pantalla las palabras que va diciendo y al terminar el texto de una pagina solicito realice el efecto de darle vuelta a la pagina y continue leyendo el cuento asi hasta terminar."
- S3 "una vez que entro en la seccion de la biblioteca y eligo un cuento ya no debe aparecer las opciones de guardar por que se supone esta guardado mejor que diga marcar como favorito"
- S4 "cuando presionemos leer cuento solo deben estar las opciones de salir, abrir el libro y leer cuento en voz alta."
- S5 "cuando presionemos leer cuento en voz alta el asistente de voz se debe desactivar para que no choque con la voz que lee el cuento"
- S6 "solo como comentario adicional una vez estemos en la vista de la lectura del cuento ya no deben aparecer las opciones de leer cuento o abrir por que se supone ya lo esta leyendo solo la opcion de salir o pausar la lectura al igual en las configuraciones del estuduante poder configurar la velocidad con la que se desea que se lea el cuento"
- S7 "Implement the design artboard design/book-reader/01-libro-abierto-cercano.html" (handoff of the chosen artboard; comment 9964bxdo: smoother page-turn transition).

## Tasks
- T1 [S1] Wizard step 5 asks only dedication yes/no, then lists student contacts; size/audience come from profile settings.
- T2 [S2] Design two book-reader artboards (word highlighting + auto page turn) in design/book-reader with gentle-design canvas.
- T3 [S3] StoryDetails replaces Guardar with Marcar como favorito.
- T4 [S4] StoryReader offers only Salir, Abrir libro, Leer cuento en voz alta.
- T5 [S5] Assistant voice is muted while narration reads the story aloud.
- T6 [S1-S5] Verification (typecheck, tests, build, check:supabase), MEMORY update, commits.
- T7 [S2, S6, S7] Handoff artboard 01: book reading view with spoken-word highlight, smoother auto page turn, dynamic actions (Salir / Pausar / Reanudar), assistant muted while reading.
- T8 [S6] Per-student reading speed setting (book_reading_speed, migration 0018, editor UI) applied to backend audio playbackRate and browser speech rate.

## Log
L1 (2026-12-22): Owner request verbatim:
1.- al crear un cuento en el 5 paso es decir despues de escoger el diseño de las imagenes me abre un modal en el cual me pide configurar tamaño de cuento y otras cosas y eso esta incorrecto por que eso ya lo tiene cada estudiante en sus configuraciones personales lo que deberia solo es preguntar si la creacion lleva dedicatoria o no, sino lleva pasa a la creacion del cuento pero si lleva ahora le debe listar los contactos que tiene guardados el estudiante para hacerle la dedicatoria
2.- utiliza gentle desing para que me des dos propuestas para que cuando entre a leer un cuento o lo seleccione me mande a una vista nueva pero donde el cuento sea como un libro y mientras el sistema nos lee el cuento nos marque en la pantalla las palabras que va diciendo y al terminar el texto de una pagina solicito realice el efecto de darle vuelta a la pagina y continue leyendo el cuento asi hasta terminar.
3.- una vez que entro en la seccion de la biblioteca y eligo un cuento ya no debe aparecer las opciones de guardar por que se supone esta guardado mejor que diga marcar como favorito
4.- cuando presionemos leer cuento solo deben estar las opciones de salir, abrir el libro y leer cuento en voz alta.
5.- cuando presionemos leer cuento en voz alta el asistente de voz se debe desactivar para que no choque con la voz que lee el cuento
L2 (2026-12-22): Gentle design delivered design/book-reader with two artboards (01-libro-abierto-cercano, 02-escenario-pagina-unica); canvas opened. Handoff chose 01-libro-abierto-cercano. Comment 9964bxdo applied: artboard leaf transition 980ms cubic-bezier(0.22, 0.61, 0.36, 1) with softer shadow, resolved; implementation uses the same curve at 920ms.
L3 (2026-12-22): Owner added reading-view refinement (S6): while reading only Salir and Pausar/Reanudar lectura remain; reading speed configurable per student. Implemented dynamic action options, per-student book_reading_speed (slow/normal/fast) in student settings + migration 0018 + editor UI, applied to audio playbackRate and browser speech rate.
L4 (2026-12-22): Native review lineage review-1fd208aecde29837 approved and acknowledged (burned) on cdbddb0. Independent verifier + review advisories found browser-speech off-by-one word highlight, fallback silent while assistant muted, pause at page boundary, unmount pause poll, missing DB CHECK, duplicated speed options and doc timing mismatch; all fixed with regression tests (StudentApp.reading.test.tsx, StoryReader boundary test, speech util tests, backend controller spec).

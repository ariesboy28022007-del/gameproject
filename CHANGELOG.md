# История изменений

История одиночного режима (до сетевой арены) и заметки по версиям. Раньше жила в README.

## 0.11.4 — карты в онлайне и регион Frankfurt

- При создании комнаты выбирается карта: Изумрудные руины, Ледяной предел или Пепельная цитадель. Карта показана в лобби, у присоединившихся — та же.
- **Лёд.** Две строки островов из трёх скользкие (в слое карты признак `ice`): на них разгон и торможение примерно втрое медленнее, как в одиночной игре. Обязательные проходы (строки 12 и 22) и верхний подъём к короне (строки 33–35) остаются обычными. Предсказание движения на клиенте знает про лёд (поле `onIce`).
- **Пепел.** Лава поднимается на 25% быстрее; раунд короче.
- У каждой карты своё оформление: небо, колонны, острова и частицы (на льду снег падает, на пепле искры летят вверх).
- `render.yaml`: добавлен `region: frankfurt`. Регион нельзя изменить у существующего сервиса: нужно создать новый и удалить старый.
- Тесты: 84 (выбор карты, лёд, лава пепла, достижимость каждого острова на ледяной карте без разбега, предсказание на льду).

## 0.11.3 — мгновенный замах

- Взмах кулака или меча и звук удара теперь появляются сразу после нажатия, не дожидаясь ответа сервера. Эхо этого звука от сервера отфильтровывается (события получили поле `by` — кто совершил действие).
- Попадание, урон и отбрасывание по-прежнему решает сервер, поэтому реакция противника приходит с сетевой задержкой. Лук (заряд и выстрел) не предсказывается. Уменьшить задержку попаданий можно только приблизив сервер (регион Frankfurt на Render).
- Тесты: 81.

## 0.11.2 — мгновенный отклик управления

- Жалоба: на удалённом сервере действие происходило через ~0,4 с после нажатия. Причина — путь «клавиша → сервер → мир → экран» занимает целый сетевой круг (около 0,3 с до Render).
- Добавлено **предсказание движения на клиенте** (`src/net/predict.js`). Свой персонаж двигается по тому же шагу физики, что и на сервере (`stepMovement` вынесен в `arena.js`), поэтому ходьба, прыжок и приседание отзываются сразу. Каждый ввод получает номер; сервер в снимке сообщает, какой уже учтён, а клиент заново проигрывает более новые. Небольшие расхождения (удар, падающий блок) сглаживаются за доли секунды, большие (более 160 px) — телепортом.
- Ввод теперь отправляется на каждом 60 Гц-такте, а сервер берёт из очереди по одному вводу на такт (очередь до 6 штук, лишнее старое пропускается, чтобы не копить задержку). Снимки мира идут 30 раз в секунду вместо 20.
- Проверка с искусственной задержкой 150 мс в каждую сторону: движение на экране начинается через ~17 мс вместо ~350 мс, итоговая позиция совпадает с серверной.
- Удары, стрельба, урон и чужие игроки по-прежнему идут через сервер, поэтому их задержка равна сетевой. Чтобы уменьшить её, перенеси сервис Render ближе (регион Frankfurt).
- Тесты: 80 (точное совпадение предсказания с сервером при задержке 0–25 тактов, очередь, сглаживание).

## 0.11.1 — управление с телефона

- В онлайн-настройки добавлен раздел «Управление»: те же замены клавиш, что и в одиночной игре (W↔↑, A↔←, S↔↓, D↔→, E↔H); выбор сохраняется и сразу применяется к подсказке и вводу.
- Кнопки на экране для телефонов и планшетов в обоих режимах (`src/touch.js`, `touch.css`): ◀ ▼ ▶, прыжок, удар, «Сундук». Касание арены наводит прицел и бьёт, как щелчок мышью. Кнопки учитывают замену клавиш и вырез экрана, держатся несколькими пальцами сразу.
- На сенсорных экранах камера ближе (персонаж крупнее), клавиатурные подсказки скрыты, панель оружия и счётчики не перекрывают кнопки; в вертикальной ориентации показывается просьба повернуть телефон.
- Сенсорный режим включается сам по типу указателя, у гибридов — по первому касанию, для проверки на компьютере — через `?touch`.
- Тесты: 75 (добавлены тесты сенсорных помощников).

## 0.11.0 — WebSocket и подготовка к деплою

- Связь с сервером переведена с «POST для ввода + SSE для мира» на один WebSocket (`/ws`). Реализация протокола своя, без зависимостей (`src/net/ws.js`): рукопожатие, маскирование, ping/pong, ограничения размера и очереди.
- Снимок мира стал в ~9 раз меньше (≈0,8 КБ вместо ≈7,6 КБ): карта островов отправляется один раз за матч, в каждом снимке остаются только состояние вершины, игроки, сундуки и стрелы. Снимок сериализуется один раз на комнату, а не для каждого игрока.
- Токен больше не передаётся в адресе: клиент отправляет его первым сообщением (`hello`).
- Быстрые нажатия прыжка, удара и «использовать» больше не теряются между отправками ввода (защёлка на клиенте); ввод отправляется 30 раз в секунду, при обрыве клиент переподключается сам.
- Защита для публичного сервера: проверка Origin у WebSocket, лимиты подключений и сообщений на адрес, `TRUST_PROXY` для работы за прокси, заголовок `Content-Security-Policy`, `/healthz`.
- Файлы для деплоя: `render.yaml`, `Dockerfile`, `.dockerignore`; описание в README.
- Тесты: 70 (добавлены WebSocket, злоупотребления протоколом, лимиты).
- Не сделано: предсказание движения на клиенте. Его имеет смысл добавлять после проверки задержки на настоящем хостинге.

## 0.10.3 — карта арены под общий прыжок

- Онлайн-арена подогнана под прыжок из `physics.js` (около 182 px): расстояние между рядами островов 98 → 120 px, боковой сдвиг между рядами 140 → 180 px, высота карты выросла (пол теперь на 4680). Скорость подъёма лавы пересчитана, чтобы раунд по-прежнему длился около трёх минут.
- Все 94 острова по-прежнему достижимы, обязательные общие острова нельзя обойти, а перепрыгнуть сразу через ряд нельзя.
- Новый тест связывает размеры карты с физикой: если изменить прыжок или гравитацию так, что ряд станет слишком высоким или его можно будет перескочить, тест упадёт и подскажет подогнать карту.
- Клиент больше не хранит размеры карты числами, а берёт их из `arena.js`.

## 0.10.2 — общая физика, меню и шрифт

- **Единая физика.** Новый `src/physics.js` хранит все числа движения (размер, скорости, прыжок, гравитация, ускорение), и одиночный режим и онлайн-арена берут их оттуда. Раньше онлайн прыгал ниже (-650 против -740), падал иначе и слабее управлялся в воздухе. В онлайне появились «койот-тайм» и буфер прыжка, как в одиночке. После удара управление ослаблено на время неуязвимости, поэтому два удара по-прежнему сбрасывают с маленького острова. Размер игрока в онлайне стал 26 пикселей, как в одиночке. Расчёт столкновений остался у каждого режима свой.
- **Меню.** Кнопка «Управление» убрана, раздел с переназначением клавиш теперь внутри «Настроек» (⚙).
- **Наложение текста.** Меню теперь раскладывается сверху вниз, а не закрепляется за разные края окна, поэтому надписи не налезают друг на друга при любой высоте окна (проверено на 390×760, 800×600, 1000×506, 1280×720, 1920×1080).
- **Шрифт.** Заголовки и кнопки используют Russo One (SIL OFL, `fonts/RussoOne-Regular.ttf`, лицензия в `fonts/OFL.txt`); заголовок без наклона.
- Починена опечатка в разметке, оставшаяся после переноса кнопки.

## 0.10.1 — рефакторинг и исправления

- Код отформатирован (Prettier), `engine.js` разделён на `engine.js` (логика) и `levels.js` (карты); общие функции вынесены в `util.js`.
- Убраны номера версий из адресов модулей: из-за разных `?v=` браузер загружал `engine.js` и `controls.js` дважды как разные модули.
- Сервер: проверка пути к файлам работала только на macOS/Linux и отклоняла все файлы на Windows; исправлено.
- Сервер: на некорректный запрос больше не возвращаются внутренние тексты ошибок; тело запроса должно быть объектом.
- Имя игрока и код комнаты принимаются только как строки (раньше объект превращался в «[object Object]»).
- Онлайн-клиент: у сетевых запросов есть таймаут (раньше один зависший запрос навсегда блокировал отправку ввода); при кратком сбое сети зажатые клавиши больше не сбрасываются.
- Добавлено 3 теста, всего 60.

## King of the Hill (одиночный режим)

A fresh browser prototype of a side-view parkour combat game. Climb floating ruins, loot weapons, survive traps, knock opponents away and claim the crown.

## Run

Requires Node.js 20+; no packages or build step needed.

```sh
npm start
```

Open http://localhost:5173. Alternatively, run `python3 -m http.server 8000` from the folder containing `index.html` and open http://localhost:8000. Use a desktop keyboard and mouse. `npm test` runs the physics and combat regression tests. Any static web server can host this directory; keep the file structure intact. This repository update does not automatically publish a website.

## Controls

| Key            | Action                                      |
| -------------- | ------------------------------------------- |
| W              | Jump (release before the next jump)         |
| A / D          | Move left / right                           |
| S              | Crouch; release to stand when there is room |
| E              | Open a nearby chest                         |
| J / Left mouse | Attack in the direction you face            |
| 1              | Fists (always available)                    |
| 2              | Sword when acquired                         |
| 3              | Bow when acquired                           |
| 4              | Pickaxe when acquired                       |
| Escape         | Pause / resume                              |

## Included

- Main menu, controls panel, persistent volume / camera shake / particle settings, pause and victory screens.
- Three separately authored maps: Emerald Ruins (saws and spikes), Frostbound Heights (slippery ice, crosswinds, falling icicles and archers), Ashen Citadel (timed fire jets, lava, heavy masonry and sword guards).
- Fixed-step physics, animated character, coyote time, jump buffering, moving platforms and low passages.
- Health, spike traps, moving saws, bottom-of-world respawn at the initial spawn, and crown victory condition.
- Sword, bow, projectiles, attack cooldowns, knockback, temporary damage immunity and biome-specific local sparring bots.
- Chest reset and loss of collected weapons on death. Infinite arrows in this prototype.
- Procedural Canvas artwork and synthesized sound effects. No external fonts, images, audio assets, services, or dependencies.

## Scope

This is an offline frontend / gameplay prototype, not networked PvP. Bots patrol their platforms and attack nearby; they are not human players and do not race to the summit. No accounts, matchmaking, backend, database or mobile touch controls yet. All three arenas share the initial crouch tutorial, but have independent routes, platform spacing, summit heights, enemies and environmental mechanics. Fire jets telegraph before activating. Player health follows the character; keyboard and inventory buttons use the same weapon selection logic.

## Code

- `src/engine.js`: level data, physics, damage, loot and win/respawn logic, independent of the DOM.
- `src/render.js`: procedural scene and character rendering.
- `src/main.js`: input, menus, audio, persistence and animation loop.
- `style.css`: interface design.

The previous Python/Kivy code, Buildozer config, images, font and soundtrack have been removed from the current tree. Earlier versions remain in Git history.

## Version 0.3

- Click each movement key in the Controls dialog to toggle its WASD default to its matching arrow. Each binding is independent, stored locally, and used by both input handling and on-screen / in-world hints.
- Lobby scenery travels horizontally toward the selected biome with a blurred transition. Rapid selections capture the current frame; reduced-motion preferences skip the travel animation.
- Underside ice spikes now deal 15 damage (with the normal immunity interval), including on moving platforms.
- Frost: collect the pickaxe at the former summit, equip slot 4, then jump from alternating walls. Holding toward a wall slows descent. Release and press the configured jump key for each jump. Six more ledges follow the shaft.
- Ash: stepping onto the sand beyond the former summit collapses it into a sealed three-guard arena. Guards have 60 HP and never respawn until a new run. Defeated guards stay dead if the player dies; the player respawns in the active arena with collected equipment. Killing all three opens the exit staircase and enables the crown.
- Emerald: two non-solid decorative trees shelter two 30-HP snakes. Snakes telegraph bites for 0.6 seconds and deal 8 damage. Two ordinary bots replace the former four to keep the tutorial forgiving.

Run `npm test` for controls, physics, hazards, complete pickaxe ascent and arena lifecycle checks. Browser visual QA has not been performed in the current execution environment.

## Version 0.4

- The right-hand guard island at y=460 before the pickaxe shaft no longer has underside icicles. Other platforms keep their ice hazards.
- Two tall, twisted hollow trees replace the small ruin trees. Their snakes remain hidden until the player lands on the same island, emerge for one second, then pursue the player without walking off the platform.
- Snakes now have 75 HP (three sword hits), a telegraphed 8-damage bite, and a non-stacking four-second poison that deals 2 damage per second. Repeated bites refresh the duration. The overhead health display shows the remaining poison time; healing chests and respawn remove it.
- The Controls dialog now also toggles E/H. The saved binding drives chest interaction, HUD hints and the nearby chest prompt.

28 automated tests pass, including emergence, pursuit, multi-hit snake combat, poison expiry/cure and E/H chest interaction. Visual browser verification remains unavailable in this environment.

## Version 0.5

- Lobby travel now animates for 1.6 seconds and is controlled by the in-game travel checkbox (on by default), rather than being silently skipped by an OS reduced-motion preference.
- The sand arena has three total lives. The third death ends the run; restart explicitly from the defeat screen. A new run restores all three guards and lives.
- An unlabelled crawl passage midway up Frost has overhead icicles: crouching is safe, standing takes damage.
- Snake poison now deals 10 HP each second for four seconds; healing still cures it.
- Pick up a reusable vine near the first snake tree with the configured E/H key. Equip slot 5, aim at the ring above the final Emerald gap and throw with mouse/J. With no mouse aim, J aims toward the visible ring in the facing direction. Move right off the ledge after attaching, pump with movement keys, and press jump to release if desired. The tower vine catches you automatically after the swing. Hold your jump key (W/up) to climb; crouch (S/down) descends. Defeat the roof guard to open the onward ledges. Death resets the carried vine and makes the pickup available again.
- The stone tower is solid; the gap exceeds the maximum ordinary jump distance. Vine simulation uses pendulum motion and gradual climbing rather than teleportation.

35 regression tests cover the full crossing, aiming, guard gate, crawl damage, three-life defeat and directional lobby travel logic. Actual browser visual QA is still not available here.

## Version 0.6

The final seven Emerald terraces are 350px wide and progressively turn left. The launch terrace ends at x=390; the far-right tower starts at x=1320, leaving a 930px ravine. The overhead anchor and vine range are adjusted for the longer swing. No lower island within ordinary jump range can reach the tower vine. The full crossing and climb pass simulation tests.

Lobby travel defaults to off. On first loading v0.6, the old saved default is reset once; subsequent explicit choices persist. 36 regression tests pass.

Настройки во время одиночной игры ставят её на паузу; закрытие возвращает в игру. Открытие из меню паузы сохраняет паузу. В онлайне настройки не останавливают матч.

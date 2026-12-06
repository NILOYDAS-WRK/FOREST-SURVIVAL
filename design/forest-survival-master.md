# FOREST SURVIVAL
## Master Game Design Document
**Version:** 2.0 (merged master; replaces GAME_DESIGN.md and the earlier v1.0 context file)
**Platform:** Web browser, desktop only (3D)
**Game type:** Multiplayer open-world forest survival adventure, 1–8 players

> **EXPLORE TOGETHER. SURVIVE TOGETHER. FEAR THE NIGHT. ENJOY THE FIRE.**

Numbers marked *(tune)* are starting values to adjust after playtesting.

---

# 0. RULE NUMBER ONE: KEEP IT SIMPLE

This is a game for friends to enjoy, not a hard survival simulator.

- If a feature makes the game harder to understand or less fun, simplify it or cut it.
- A new player should be able to start playing without reading anything.
- Few meters, few keys, short menus, easy crafting, small inventory.
- Every action shows its key on screen.
- When in doubt, choose the option that is more fun with friends.

Avoid: complicated crafting trees, huge inventories, unnecessary survival meters, deep menus, artificial restrictions.
Prioritise: exploration, cooperation, wildlife, hunting, bonfires, atmosphere, social fun.

---

# 1. GAME VISION

A 3D multiplayer forest adventure that combines four experiences:

1. Exploration and adventure.
2. Survival and hunting.
3. Night-time horror and danger.
4. Relaxation, friendship and social activities around the campfire.

Players enter a fresh forest together. By day they explore, gather, fish, hunt, cook and build. At night wolves and zombies attack, and players defend and rescue each other. When the danger passes, they gather around the bonfire to play music, sing, dance and relax. When everyone leaves, the world disappears.

---

# 2. TECHNOLOGY (APPROVED)

Everything must be free: no paid hosting, and free for players. Desktop browsers only. The game is published publicly for anyone to play (ads may come later), so many groups can be playing at once.

| Area | Choice |
|---|---|
| 3D engine | Babylon.js |
| Language / build | TypeScript + Vite |
| Graphics | WebGPU (Snapshot Rendering where possible), WebGL fallback |
| Physics | Havok (Babylon plugin), in the browser |
| Enemy / animal pathfinding | Recast navigation, in the browser of the player controlling the creature |
| Multiplayer | Colyseus, self-hosted, WebSockets (wss). **Hybrid:** the server owns the rules and important data; players' browsers run the creatures (see below) |
| Server hosting | Render free web service now; Oracle Cloud Always Free later if many people play |
| Website hosting | Vercel or Cloudflare Pages, auto-deploy from GitHub |
| Models | Blender; free packs from Quaternius, Kenney, Poly Pizza; GLB/glTF |
| Textures / skies | Poly Haven (free textures and HDRIs) |
| Animations | Mixamo |
| Audio | Kenney audio, Freesound (free licences) |
| Asset compression | gltfpack or glTF-Transform (Meshopt/Draco, KTX2) |
| Debugging | Babylon Inspector |

Notes:
- Render's free server sleeps after ~15 minutes with no players and takes about 30–60 seconds to wake. The home page shows a friendly loading screen, **"Starting the game server, please wait…"** with a progress animation, and continues automatically when the server answers.
- Performance target: smooth 60 FPS on an ordinary laptop. Use LOD, instancing for vegetation, limited view distance, capped active creatures and particles.

### Who decides what (hybrid multiplayer)

Graphics, sound, controls, animation and your own movement always run in your browser. For the shared world:

**The server decides (light data, prevents cheating):**
- Rooms, room codes, lobby, room leader handover.
- Health, hunger, warmth, lifelines, the downed timer, death and elimination.
- Inventory, camp storage, crafting results, building, fire, weather, day and night.

The server checks every player request ("I picked up wood", "I hit the wolf for 12 damage") and **rejects anything that doesn't make sense**: too far away, too much damage, too fast, not owned, not enough materials.

**Players' browsers run the creatures:**
- Each wolf, zombie and animal is controlled by the browser of the **nearest player**. That browser runs its movement, pathfinding and decisions, and sends its position and actions to the server.
- If that player leaves, lags out or moves far away, control passes smoothly to another nearby player's browser, so the creature keeps going without a jump.
- The server only passes creature updates along and does basic sanity checks (speed, position, damage). Damage to players from creatures is still applied by the server.
- Creatures far from every player **sleep** and are not simulated by anyone.

**Server stays light and portable:**
- The server never runs physics, pathfinding or creature thinking, so many rooms fit on one free server.
- Standard Node.js with no host-specific features. All settings come from environment variables (port, allowed website address, room limit), so it can move to another server (for example Oracle Cloud Always Free) without code changes.

---

# 3. ROOMS AND SESSIONS

### Home screen
Two buttons: **Create Game** and **Join Game**.

### Creating and joining
1. A player selects Create Game; the server generates a unique room code.
2. The creator shares the code with friends.
3. Friends enter the code and join the **lobby**, which lists every connected player.
4. The room leader presses **Start**. The game begins for everyone.
5. After Start the room is **locked**: no new players. A player who was in the game at Start and disconnects by accident can rejoin.
6. 1–8 players per room. Solo play must work.

### Waking the server
If the free server is asleep, the home screen shows "Starting the game server, please wait…" with a progress animation, then shows Create Game and Join Game by itself when the server is ready. No button to press.

### Server full
The server has a room limit (set by an environment variable). When it is reached, Create Game shows "All game servers are busy. Please try again in a few minutes." Rooms already running are never affected.

### Host-independent play
- The rules and important data live on the server, never in one player's browser. Creatures run in the nearest player's browser and move to another player's browser automatically (see section 2), so no single player is the host.
- Any player can leave at any time, including the creator. The others keep playing.
- If the room leader leaves, another remaining player automatically becomes leader.
- The game continues while at least one player remains.

### End of session (no saving)
When the last player leaves:
- the session ends and the world, structures, storage, animals and enemies are deleted;
- the room code becomes invalid;
- all temporary data is cleared.

There is **no saving**. While a room is active, the world keeps going through every day and night and everything built stays. Every new room is a fresh adventure.

---

# 4. CONTROLS

**One key = one job. The key is always shown on screen.** A new player only needs W A S D, Space, Shift, mouse, E, 1–9 and Tab.

| Key | Action |
|---|---|
| W A S D | Move |
| Mouse | Look |
| Space | Jump |
| Shift (hold) | Sprint |
| Ctrl / C | Crouch |
| Left click | Use selected item: chop, attack, shoot, cast fishing line, place building piece |
| Right click | Eat selected food; aim bow/crossbow; cancel building |
| E | Interact: pick up, drink at river, open/close door, open storage, add wood, cook, rest/sleep, pick up / put down a downed player |
| 1–9 / mouse wheel | Select hotbar slot |
| Tab | Inventory and crafting |
| B | Build menu |
| R | Reload crossbow; rotate building piece |
| Q | Drop selected item |
| X | Emote wheel |
| Enter | Chat |
| Esc | Pause menu (settings, controls, unstuck, leave game) |
| H / F1 | Controls screen |

- **Interaction prompts** near the crosshair: `[E] Drink`, `[E] Add wood`, `[E] Open storage`, `[E] Pick up Rahul`, `[Right-click] Eat berries`.
- **Key-hint panel** (bottom-right) shows the keys for what the player is doing right now. Can be hidden.
- All key bindings live in **one keymap file** in the code, so prompts, hints, the controls screen and rebinding always match.
- Keys can be rebound in settings.

---

# 5. HUD AND ONBOARDING

- Hotbar bottom-centre with slot numbers.
- Bottom-left: **health, hunger, warmth** bars with icons. A small stamina bar appears only while sprinting. Bars flash when low.
- Lifelines shown as small icons next to the health bar (see section 15).
- Time-of-day indicator; "Night is coming" warning at dusk.
- Player names above heads. Downed players show a marker and countdown visible to teammates.
- Chat box bottom-left; messages also appear as bubbles above heads.
- First game: short one-at-a-time tips (move, jump, chop, eat, drink, craft, build, light fire). Can be turned off.

---

# 6. THE FOREST

### Environment
Dense forest with several tree species, grass, bushes, rocks, fallen branches and logs, rivers, ponds, natural terrain, open clearings, hidden spots and good camping locations. World about 4 km across *(tune)*.

### Day and night
- Smooth cycle. Full day ≈ 20 real minutes *(tune)*: day 12, dusk 1, night 6, dawn 1.
- **Morning:** warm sunlight, natural sky and clouds, birds flying and singing, bright visibility.
- **Night:** dark, frightening forest; clear starry sky; moonlight; darker areas between trees; strong warm torch and bonfire light. Players can always see the ground near them. Beautiful but scary.

### Weather
- Wind, rain, fog, clouds, changing conditions.
- **Wind** moves grass, bushes, branches and leaves naturally; trees and leaves move with slightly different patterns.
- **Rain** chills players outside a shelter and puts out any fire without a roof over it. Rain splash effects.
- **Fog** sometimes at dawn and night for atmosphere.

### Water
Flowing rivers and still ponds with moving surfaces, ripples, reflections and natural shorelines. Never a flat static blue plane. Used for drinking and fishing.

---

# 7. SOUND

Sound is a key part of the atmosphere and gives gameplay warnings.

- **Day:** birdsong (especially in the morning), wind through trees and grass, river and water sounds, rustling leaves.
- **Night:** crickets, owls, wind, distant wolf howls.
- **Wind:** rustling that grows louder when the wind picks up.
- **Wolf warning:** when a wolf comes near, it howls. The howl is 3D (comes from the wolf's direction) and gets louder as it gets closer, so players know to get ready to fight.
- **Zombie warning:** zombies groan as they approach, heard before they are seen.
- **Actions:** chopping, footsteps on grass/wood/water, fire crackling, rain, eating, crafting, building, hits.
- **Guitar emote** plays a guitar loop nearby players can hear.
- Volume sliders: master, music, effects, ambience.

---

# 8. WILDLIFE

| Animal | Behaviour |
|---|---|
| Deer | Graze and wander; run away when players approach or attack. Hunted for meat. |
| Rabbit | Quick; hide or flee from players. Hunted for meat. |
| Bird | Fly and sing; atmosphere only. |
| Fish | Live in rivers and ponds; caught with the fishing rod. |
| Wolf | See section 9. |

---

# 9. ENEMIES AND NIGHT DANGER

### Wolves (wildlife and enemy)
- Roam the wild zone (300 m+ from spawn *(tune)*) by day, often in packs of 2–3; hunt deer and rabbits.
- Attack players who come close, especially players exploring alone.
- At night they come to the camp and hunt players.
- Afraid of fire: they won't step into bonfire light.
- Howl when near a player (see section 7).

### Zombies
- Appear about a minute after sunset *(tune)*, giving players time to get back to camp and light the fire.
- Walk towards the nearest player or the camp, attack players and hit walls and doors.
- Fall apart at sunrise.

### Shared enemy rules
- **Chase and give up:** an enemy that spots a player chases them. If the player gets far enough away, it gives up and returns to its area. Wolves are slower than a sprinting player; zombies are slower than walking.
- Nothing attacks a downed player.
- Enemy numbers scale with player count, with a cap for performance.
- Enemies flash and make a sound when hit; a small health bar appears above them when damaged.

### Core loop
Day is a rush to gather food, wood and stone and build up camp before dark. Night is about surviving together around the fire. Peaceful exploration by day, real danger by night.

---

# 10. PLAYER NEEDS (ONLY THREE METERS)

| Meter | Goes down | Goes up | When empty |
|---|---|---|---|
| Health | Damage, poison, empty hunger or warmth | Food (cooked is best), resting, slow regen when hunger and warmth are healthy | Player is **downed** |
| Hunger | Slowly over time *(tune)* | Eating; drinking at the river also refills a little | Health slowly drains |
| Warmth | At night, in rain, in water | Near a fire, in a shelter, resting, holding a torch (small) | Health slowly drains, movement slower |

- **Water:** E at a river or pond to drink. Drinking counts towards hunger. No separate thirst meter (keep it simple).
- **Stamina:** small bar visible only while sprinting; refills quickly.

---

# 11. STARTING EQUIPMENT

Every player starts with:
1. **Axe:** chop trees, gather resources, basic defence.
2. **Torch:** light in the dark, small warmth, see dangerous creatures.
3. **Fishing rod:** catch fish in rivers and ponds.

---

# 12. INVENTORY AND STORAGE

### Personal inventory
- Small backpack (16 slots) + 9-slot hotbar. Keep it small.
- Items stack (wood, stone, berries, arrows, meat, fish). Tools don't stack.
- Q drops an item; anyone can pick it up.

### Camp storage
- Players can build a **storage chest** at camp (in the build menu).
- `[E] Open storage` shows the chest and the player's inventory side by side; drag items between them.
- **Shared:** every player can put items in and take items out.
- Large capacity (e.g. 40 slots *(tune)*). Players can build more than one.
- Storage is deleted with the world when the session ends.

---

# 13. GATHERING, FOOD AND COOKING

### Gathering
- Chop trees with the axe (~5 hits *(tune)*); trees fall and drop wood. Trees regrow after a while.
- Collect branches, sticks and stones from the ground.
- Gather berries and mushrooms from bushes and the forest floor. They regrow.
- Hunt deer and rabbits; catch fish.
- Pickups show a small notice ("+3 Wood").

### Food

| Food | Effect |
|---|---|
| Red berries | Small hunger refill |
| Wild apples | Small hunger refill |
| Safe mushrooms | Small hunger refill |
| **Poison berries / poison mushrooms** | Lose health and move slower for a short time |
| Raw fish / raw meat | Refills hunger, restores some health |
| Cooked fish / cooked meat | Refills much more hunger and restores much more health |

Exact values balanced in playtesting *(tune)*. Poisonous food should look similar to safe food but be learnable (e.g. darker colour, spots).

### Fishing (important feature, must look top quality)
- Fish in rivers and ponds with the starting fishing rod.
- Stand at the water, left-click to cast, wait for the bobber to dip (with a splash sound), click to reel in.
- **Full animation sequence, every step visible and smooth:**
  1. Character raises the rod and swings it back.
  2. Casting swing; the line flies out in a curve and the bobber lands with a splash and ripples.
  3. Waiting idle: rod held naturally, line hangs from the rod tip to the bobber, bobber gently floats on the moving water.
  4. Bite: bobber dips and bobs, small splash, rod tip bends.
  5. Reel in: character pulls back, the fish breaks the surface and swings up on the line with a splash.
  6. Character takes the fish; it goes into the inventory.
- A real visible line (rope/curve) connects the rod tip to the bobber at all times.
- Other players see the whole sequence in sync.

### Cooking
Stand at a lit bonfire with raw food selected and press E. Takes a few seconds with a sizzle sound.

---

# 14. CRAFTING AND BUILDING

### Crafting (Tab)
Simple list of recipes; craftable ones highlighted, missing materials shown in red. Examples *(tune)*:

| Item | Materials |
|---|---|
| Torch | 1 stick + 1 fibre |
| Spear (bhala) | wood + stone |
| Bow + arrows | wood + fibre (arrows: wood + stone) |
| Crossbow + bolts | more wood, stone and fibre |
| Bandage | fibre (heals over time) |

### Building (B)
- A **ghost preview** follows the crosshair (green = can place, red = can't). R rotates, left-click places, right-click cancels.
- Buildable: **bonfire**, **shelter**, **storage chest**, **cooking spit/rack**, walls, **doors/gates**, spike barricades.
- **Doors and gates** open and close with E; any player can use them.
- **Removing:** hold E on any built piece (or hit it with the axe) to take it down and get half the materials back.
- **Never trap players:** pieces can't be placed overlapping a player; the pause menu has an **Unstuck** button.
- Night enemies can damage walls and doors; repair by hitting with the axe while holding wood.

### Bonfire
- Built from wood and stone. Burns wood over time; E adds wood or relights it.
- Gives light, warmth, cooking, safety from wolves, and is where downed players recover.
- Rain puts it out unless it is under a roof.
- Realistic flames, glowing embers, smoke, sparks and warm dynamic light on nearby characters and objects.

### Shelter
- Big enough to use: about 6 m × 6 m inside, roof about 3 m high *(tune)*. Several players can walk in standing up and move freely. Wide entrance that never snags players.
- Keeps rain off players and off a fire placed under it.
- **Rest spots** (sleeping mats, room for up to 8): `[E] Rest` to lie or sit down with an animation; warmth rises, health slowly regenerates. E again or move to get up.

---

# 15. DOWNED, RESCUE, LIFELINES AND SPECTATING

### Downed
- When health reaches zero, the player is **downed**: falls to the ground, can't move normally or fight, can still chat.
- A **60-second timer** starts, visible to the downed player and to teammates (marker shown through trees).

### Rescue
- A teammate presses E to **pick the downed player up on their shoulder**. The **timer stops** while they are carried.
- While carrying: slower movement, no weapons.
- The carrier can put the player down (E) if needed; the timer then continues from where it stopped.
- Carried to camp and placed near a lit bonfire, the player becomes **stable**, warms up, and after a short recovery *(tune: ~10 s)* stands up with partial health. Eating afterwards restores more health.
- Being downed and rescued **does not cost a lifeline**.

### Death and lifelines
- If nobody picks the player up within 60 seconds, the player **dies**.
- Every player has **two lifelines**. Dying uses one: the player respawns at camp (by the bonfire, or at spawn if there is no camp) after a short wait, keeping their items *(tune)*.
- The **third death eliminates** the player.

### Eliminated: spectator mode
- The player can no longer play in this session.
- They can **spectate** teammates (switch between players) and keep chatting.
- They stay in the room until they choose to leave.

### Special cases
- **Solo play:** nobody can rescue, so going down counts as dying (uses a lifeline). Third death = game over.
- **Everyone eliminated:** a "Game Over" screen appears for the whole group with an option to create a fresh room.

---

# 16. CAMPFIRE SOCIAL TIME AND EMOTES

The bonfire is the main social meeting point; the game should feel like a group camping trip.

- X opens the emote wheel: **sit, wave, dance, play guitar, sing (music notes above head), clap, cheer, laugh, sleep**.
- Emotes can be used anytime; best around the fire. Several players can emote at once and everyone sees them in sync.
- Sitting by the fire for a while gives a small "cosy" bonus (slow health regen).
- Text chat (Enter) with bubbles above heads. No built-in voice chat (players use Discord or WhatsApp).

---

# 17. COMBAT

- Left-click attacks; each attack uses a little stamina.
- Melee: axe (weak), spear (stronger, longer reach).
- Ranged: bow (hold right-click to aim, left-click to shoot), crossbow (stronger, slower reload with R). Arrows/bolts can be picked up again.
- Small knockback on hit; screen edges flash red when hurt.
- Friendly fire off.

---

# 18. CHARACTERS AND ART

- Stylised / low-poly look that runs well in the browser and looks consistent, made as beautiful as possible with lighting, fog, wind and particles.
- Free character model (e.g. Quaternius) with Mixamo animations: idle, walk, run, jump, crouch, chop, attack, bow/crossbow shoot, hit, downed, carry, being carried, eat, drink, fish, rest/sleep, sit, guitar, sing, wave, dance, clap, cheer, laugh.
- Items (axe, torch, rod, spear, bow, crossbow) attached to the hand bone so the grip looks natural.
- **Animation quality bar: top level.** Every action has a proper, smooth animation; nothing snaps, slides or pops. Feet don't slide while walking, hands hold tools correctly, transitions blend smoothly (idle → walk → run → action), and every action (chopping, fishing, eating, carrying, building, emotes) looks natural from both first-person and other players' view. If an animation looks wrong, fix it before moving on.
- Each player gets a different colour or outfit so friends can tell each other apart.

---

# 19. SETTINGS

Graphics quality, view distance, shadows; mouse sensitivity, invert Y; key rebinding; volume sliders; tutorial tips on/off.

---

# 20. DEVELOPMENT APPROACH

Build in phases. Each phase is tested in the browser and approved before the next begins. **Do not destroy or rewrite working systems unnecessarily.**

1. Confirm architecture and project setup (section 2).
2. Main menu, room codes, lobby, host-independent rooms, deploy online for early testing with friends.
3. Forest terrain, player movement, jump, camera, controls, HUD.
4. Environment: day/night, sky, wind, weather, water, ambient sounds.
5. Wildlife and animal behaviour.
6. Tools, gathering, inventory, crafting.
7. Food, fishing, cooking, poison.
8. Bonfire, shelter, storage, doors, building.
9. Enemies, night events, wolf howls and zombie groans.
10. Downed, carry, lifelines, spectator mode.
11. Emotes, campfire social features, chat.
12. Graphics polish, optimisation, final testing and deployment.

---

# 21. CORE IDENTITY

The game is not only about survival. It is about **friendship, exploration, teamwork, atmosphere and having fun together.** Keep it simple.

**EXPLORE TOGETHER. SURVIVE TOGETHER. FEAR THE NIGHT. ENJOY THE FIRE.**

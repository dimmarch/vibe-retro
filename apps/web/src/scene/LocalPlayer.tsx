import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BoxGeometry,
  EdgesGeometry,
  LineBasicMaterial,
  Matrix4,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
  type LineSegments,
  type Mesh,
  type Object3D,
} from 'three';
import { groupStacks, KITCHEN_CHAIR, SCENE, SEATS, SIP_ANIM_MS, type Seat, type CardDto, type Held, type MyVotes, type ParticipantDto } from '@campfire/shared';
import { api, ApiError } from '../api/client';
import { useKeys } from '../input/keys';
import { currentSlots, roastBusy, selectMyUnitVotes, selectOwnRoast, useRoom } from '../state/room';
import { drunkAt, useDrunk, wobble } from '../state/drunk';
import { heldItemOf } from '../state/slots';
import { cursorVisible, useUi } from '../state/ui';
import { pluralRu } from '../ui/plural';
import { resolveMove } from './collision';
import { aimTargets, pickInteraction, runInteraction, type Interaction } from './interaction';

export const EYE_STANDING = 1.6;
export const EYE_SEATED = 1.15;
export const LOOK_SENSITIVITY = 0.0022; // rad per pixel of mouse movement
export const PITCH_LIMIT = 1.4;
export const SEATED_YAW_LIMIT = 1.396; // ±80° around the seat's facing
export const WALK_SPEED = 3; // m/s
export const STAND_OFFSET = 0.9; // metres away from the fire when standing up
const CHAIR_STAND_OFFSET = 0.75; // metres along the kitchen's local +z (towards the main campfire) when standing up from the chair
const TRANSFORM_INTERVAL = 1 / 15; // s
const EPS_POS = 0.01;
const EPS_ANGLE = 0.005;
const INTERACTABLES_REFRESH = 1; // s between rescans of the scene for interactable meshes

export type LocalSelf = Pick<ParticipantDto, 'seatId' | 'pos' | 'yaw' | 'pitch'>;

type Props = {
  self: LocalSelf;
  /** seatId → occupying userId (null / missing = free). */
  seats: Record<string, string | null>;
  onSit(seatId: string): void;
  onStand(): void;
  onTransform(pos: [number, number], yaw: number, pitch: number, held: Held): void;
  onTake(item: 'beer' | 'log'): void;
  onSip(): void;
  onFeedFire(): void;
  onRoast(): void;
};

const DIGIT_SLOTS = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];

/** Where the player lands when leaving a seat: radially away from the fire (logs), or out of the kitchen's fire's way (chair). */
export function standUpPoint(seat: Seat): [number, number] {
  if (seat.kind === 'chair') {
    const kitchenYaw = seat.yaw - KITCHEN_CHAIR.yaw;
    return [
      seat.pos[0] + Math.sin(kitchenYaw) * CHAIR_STAND_OFFSET,
      seat.pos[1] + Math.cos(kitchenYaw) * CHAIR_STAND_OFFSET,
    ];
  }
  const r = Math.hypot(seat.pos[0], seat.pos[1]);
  return [seat.pos[0] + (seat.pos[0] / r) * STAND_OFFSET, seat.pos[1] + (seat.pos[1] / r) * STAND_OFFSET];
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const seatById = (id: string | null) => (id ? SEATS.find((s) => s.id === id) : undefined);

const highlightGeo = new EdgesGeometry(new BoxGeometry(1, 1, 1));
const highlightMat = new LineBasicMaterial({ color: '#fff3c0', toneMapped: false, fog: false });
const SCREEN_CENTRE = new Vector2(0, 0);

/**
 * First-person controller of the local participant (no body is drawn for yourself).
 *
 * Yaw convention matches SEATS: the view direction is (sin yaw, cos yaw) on the XZ plane; positive pitch
 * looks up. Seated: look only (yaw within ±80° of the seat), eye at 1.15 m. Standing: WASD at 3 m/s with
 * collisions, eye at 1.6 m. Every frame the crosshair ray picks the F target and outlines it.
 */
/** F on the pin box: the server gives out pins once per participant; its error text is shown as is. */
let takingPins = false;
function takePinsFromBox() {
  const roomId = useRoom.getState().room?.id;
  if (!roomId || takingPins) return;
  takingPins = true;
  api
    .takePins(roomId)
    .then((res) => {
      useRoom.getState().applyPins(res.pins);
      // Straight into the hand, like a taken bottle or log (pins live in slot 0).
      if (res.pins > 0) useUi.getState().setHeldSlot(0);
      useUi.getState().showToast(`+${res.pins} ${pluralRu(res.pins, 'булавка', 'булавки', 'булавок')}`);
    })
    .catch((e: unknown) => {
      useUi.getState().showToast(e instanceof ApiError ? e.message : 'Не удалось взять булавки');
    })
    .finally(() => {
      takingPins = false;
    });
}

/** F on a card with a pin in hand while voting: the server's error text (no pins, maximum, …) is shown as is. */
function voteForCard(cardId: string) {
  api
    .vote(cardId)
    .then((res) => useRoom.getState().applyPins(res.pins, res.myVotes))
    .catch((e: unknown) => {
      useUi.getState().showToast(e instanceof ApiError ? e.message : 'Не удалось проголосовать');
    });
}

/** All votes and my own votes per board unit, by the id of its top card (see pickInteraction's `unitVotes`). */
function unitVotesOf(
  cards: Record<string, CardDto>,
  myVotes: MyVotes,
): { votes: Record<string, number>; mine: Record<string, number> } {
  const votes: Record<string, number> = {};
  const mine: Record<string, number> = {};
  for (const u of groupStacks(Object.values(cards))) {
    votes[u.top.id] = u.votes;
    mine[u.top.id] = selectMyUnitVotes(myVotes, u);
  }
  return { votes, mine };
}

const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export function LocalPlayer({ self, seats, onSit, onStand, onTransform, onTake, onSip, onFeedFire, onRoast }: Props) {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const canvas = useThree((s) => s.gl.domElement);

  const st = useRef({ pos: [...self.pos] as [number, number], yaw: self.yaw, pitch: self.pitch });
  const seatRef = useRef<string | null>(null);
  const props = useRef({ seats, onSit, onStand, onTransform, onTake, onSip, onFeedFire, onRoast });
  props.current = { seats, onSit, onStand, onTransform, onTake, onSip, onFeedFire, onRoast };
  const target = useRef<{ interaction: Interaction; object: Object3D | null } | null>(null);
  const sent = useRef({ pos: [NaN, NaN] as [number, number], yaw: NaN, pitch: NaN, at: -Infinity, held: null as Held });
  const interactables = useRef<{ list: Object3D[]; at: number }>({ list: [], at: -Infinity });
  const highlight = useRef<LineSegments>(null);
  // Recomputed only when the cards or my votes change (not every frame).
  const unitVotes = useRef<{
    cards: Record<string, CardDto> | null;
    myVotes: MyVotes | null;
    votes: Record<string, number>;
    mine: Record<string, number>;
  }>({ cards: null, myVotes: null, votes: {}, mine: {} });
  const raycaster = useMemo(() => new Raycaster(), []);
  const tmp = useMemo(
    () => ({ m: new Matrix4(), v: new Vector3(), s: new Vector3(), q: new Quaternion() }),
    [],
  );

  // Sitting snaps to the seat; standing up steps 0.9 m away from the fire (from the chair: 0.75 m towards the main campfire).
  useLayoutEffect(() => {
    const prev = seatRef.current;
    seatRef.current = self.seatId;
    const s = st.current;
    const seat = seatById(self.seatId);
    if (seat) {
      s.pos = [...seat.pos];
      s.yaw = seat.yaw;
      return;
    }
    const old = seatById(prev);
    if (old) {
      const out = standUpPoint(old);
      s.pos = resolveMove(out, out);
    }
  }, [self.seatId]);

  const keys = useKeys((code) => {
    if (code === 'Space') {
      if (seatRef.current) props.current.onStand();
      return false;
    }
    if (seatRef.current && MOVE_CODES.has(code)) {
      useUi.getState().pokeStandHint();
      return false;
    }
    const slot = DIGIT_SLOTS.indexOf(code);
    if (slot >= 0) {
      useUi.getState().toggleSlot(slot, currentSlots(useRoom.getState()));
      return true;
    }
    if (code !== 'KeyF') return false;
    return runInteraction(target.current?.interaction ?? null, cursorVisible(useUi.getState()), {
      sit: (seatId) => props.current.onSit(seatId),
      openCard: (type) => useUi.getState().openModal('card', { type }),
      openBoard: () => useUi.getState().openModal('board'),
      takePins: takePinsFromBox,
      vote: voteForCard,
      toast: (text) => useUi.getState().showToast(text),
      take: (item) => props.current.onTake(item),
      sip: () => {
        const r = useRoom.getState();
        const at = r.sipAt[r.selfId ?? ''];
        if (at !== undefined && performance.now() - at < SIP_ANIM_MS) return;
        props.current.onSip();
      },
      feedFire: () => props.current.onFeedFire(),
      roast: () => props.current.onRoast(),
    });
  });

  // Mouse look: only while the pointer is locked to our canvas and no cursor is wanted.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas || cursorVisible(useUi.getState())) return;
      const s = st.current;
      s.yaw = wrapAngle(s.yaw - e.movementX * LOOK_SENSITIVITY);
      s.pitch = clamp(s.pitch - e.movementY * LOOK_SENSITIVITY, -PITCH_LIMIT, PITCH_LIMIT);
      const seat = seatById(seatRef.current);
      if (seat) s.yaw = seat.yaw + clamp(wrapAngle(s.yaw - seat.yaw), -SEATED_YAW_LIMIT, SEATED_YAW_LIMIT);
    };
    document.addEventListener('mousemove', onMove);
    return () => document.removeEventListener('mousemove', onMove);
  }, [canvas]);

  useEffect(() => () => useUi.getState().setAim(null), []);

  // A change of the item in hand is sent on the next frame even if we stand still.
  useEffect(
    () =>
      useUi.subscribe((s, prev) => {
        if (s.heldSlot !== prev.heldSlot) sent.current.at = -Infinity;
      }),
    [],
  );

  useFrame((state, delta) => {
    const s = st.current;
    const dt = Math.min(delta, 0.1);
    const seat = seatById(seatRef.current);
    const ui = useUi.getState();

    // ---- walking
    if (!seat && ui.modal === null) {
      const k = keys.current;
      const fwd = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
      const right = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
      if (fwd || right) {
        const fx = Math.sin(s.yaw);
        const fz = Math.cos(s.yaw);
        // right = forward × up = (-fz, fx)
        let dx = fx * fwd - fz * right;
        let dz = fz * fwd + fx * right;
        // Drunk: the walking direction wanders (standing and moving only).
        const w = wobble(state.clock.elapsedTime, drunkAt(useDrunk.getState().drunk, performance.now()));
        if (w) {
          const c = Math.cos(w);
          const sn = Math.sin(w);
          [dx, dz] = [dx * c - dz * sn, dx * sn + dz * c];
        }
        const len = Math.hypot(dx, dz);
        dx = (dx / len) * WALK_SPEED * dt;
        dz = (dz / len) * WALK_SPEED * dt;
        s.pos = resolveMove(s.pos, [s.pos[0] + dx, s.pos[1] + dz]);
      }
    }

    // ---- camera (camera looks down its local -Z, hence yaw + π)
    camera.position.set(s.pos[0], seat ? EYE_SEATED + seat.lift : EYE_STANDING, s.pos[1]);
    camera.rotation.set(s.pitch, s.yaw + Math.PI, 0, 'YXZ');
    camera.updateMatrixWorld();

    // ---- crosshair target
    const now = state.clock.elapsedTime;
    if (now - interactables.current.at > INTERACTABLES_REFRESH) {
      const list: Object3D[] = [];
      scene.traverse((o) => {
        if (o.userData.interact) list.push(o);
      });
      interactables.current = { list, at: now };
    }
    raycaster.setFromCamera(SCREEN_CENTRE, camera);
    raycaster.far = SCENE.interactDistance;
    const room = useRoom.getState();
    const heldItem = heldItemOf(ui.heldSlot, currentSlots(room));
    const targets = aimTargets(interactables.current.list, { voteMode: room.voting && heldItem === 'pin', fireTarget: heldItem === 'log' || heldItem === 'stick' });
    const hit = ui.modal === null ? raycaster.intersectObjects(targets, false)[0] : undefined;
    if (room.cards !== unitVotes.current.cards || room.myVotes !== unitVotes.current.myVotes) {
      unitVotes.current = { cards: room.cards, myVotes: room.myVotes, ...unitVotesOf(room.cards, room.myVotes) };
    }
    const interaction = pickInteraction(hit ?? null, {
      seats: props.current.seats,
      seated: !!seat,
      pins: room.pins,
      voting: room.voting,
      held: heldItem,
      inventory: room.inventory,
      unitVotes: unitVotes.current.votes,
      maxVotes: room.settings.maxVotesPerCard,
      myUnitVotes: unitVotes.current.mine,
      oneVotePerCard: room.settings.oneVotePerCard,
      pos: s.pos,
      roastBusy: roastBusy(selectOwnRoast(room), performance.now()),
    });
    target.current = interaction ? { interaction, object: interaction.kind === 'sip' ? null : (hit?.object ?? null) } : null;
    ui.setAim(interaction);

    // ---- highlight: a box slightly larger than the target's bounds
    const line = highlight.current;
    if (line) {
      const obj = target.current?.object as Mesh | undefined;
      const geo = obj?.geometry;
      line.visible = !!geo;
      if (obj && geo) {
        if (!geo.boundingBox) geo.computeBoundingBox();
        const box = geo.boundingBox!;
        box.getCenter(tmp.v);
        box.getSize(tmp.s).addScalar(0.03);
        line.matrix.copy(obj.matrixWorld).multiply(tmp.m.compose(tmp.v, tmp.q, tmp.s));
        line.matrixWorldNeedsUpdate = true;
      }
    }

    // ---- transform out (≤ 15 Hz, only when changed)
    const last = sent.current;
    if (now - last.at >= TRANSFORM_INTERVAL) {
      const moved =
        !(Math.hypot(s.pos[0] - last.pos[0], s.pos[1] - last.pos[1]) < EPS_POS) ||
        !(Math.abs(wrapAngle(s.yaw - last.yaw)) < EPS_ANGLE) ||
        !(Math.abs(s.pitch - last.pitch) < EPS_ANGLE);
      const held: Held = heldItem;
      if (moved || held !== last.held) {
        sent.current = { pos: [...s.pos], yaw: s.yaw, pitch: s.pitch, at: now, held };
        props.current.onTransform([...s.pos], s.yaw, s.pitch, held);
      }
    }
  });

  return (
    <>
      <lineSegments
        ref={highlight}
        geometry={highlightGeo}
        material={highlightMat}
        matrixAutoUpdate={false}
        visible={false}
        renderOrder={10}
      />
    </>
  );
}

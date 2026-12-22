import type { LocalText } from '@deadair/shared';
import { shuffled, type Random } from '../random.js';
import type { Shift } from './shift.js';

/**
 * The files on the computer, in both languages. They live on the server: a client gets the title
 * when the desktop opens and the contents only when somebody opens the file.
 */
export interface FileText {
  title: LocalText;
  body: LocalText;
  deleted: boolean;
}
export interface Facts {
  shift: Shift;
  range: readonly [number, number];
  shaftCode: string;
}
type Template = (facts: Facts) => Omit<FileText, 'deleted'>;

const text = (en: string, sq: string): LocalText => ({ en, sq });

/** The email with the range for the pressure. Always there, always in the recycle bin. */
const RANGE: Template[] = [
  ({ range: [low, high], shift }) => ({
    title: text('RE: Plate at the gauge', 'RE: Pllaka te manometri'),
    body: text(
      `From: ${shift.staff[1]!.name}\n\nThe plate at the gauge has rusted away again. Below ${low} the pumps stall, above ${high} the old pipes burst. Keep it in between.\n\nI won't put up another plate. Write it down this time.`,
      `Nga: ${shift.staff[1]!.name}\n\nPllaka te manometri është ndryshkur përsëri. Nën ${low} pompat ndalen, mbi ${high} tubat e vjetër plasin. Mbajeni në mes.\n\nNuk vendos më pllakë tjetër. Këtë herë shënojeni diku.`,
    ),
  }),
  ({ range: [low, high], shift }) => ({
    title: text('Burst pipe on Tuesday', 'Tubi i plasur të martën'),
    body: text(
      `From: ${shift.staff[2]!.name}\n\nThat was the third pipe this year. The needle was past ${high}, and nobody upstairs said a word. At less than ${low} the pumps don't even start.\n\nSo: ${low} to ${high}, and one of you stays at the gauge.`,
      `Nga: ${shift.staff[2]!.name}\n\nKy ishte tubi i tretë këtë vit. Shigjeta e kaloi ${high} dhe askush lart nuk tha asnjë fjalë. Nën ${low} pompat as nuk nisen.\n\nPra: nga ${low} deri në ${high}, dhe njëri nga ju rri te manometri.`,
    ),
  }),
];

const SHAFT: Template = ({ shaftCode }) => ({
  title: text('Service shaft', 'Pusi i shërbimit'),
  body: text(
    `The hatch at the pump office has a code lock now, because people kept using the ladder as a shortcut.\n\nCode: ${shaftCode}\n\nFor maintenance only. From inside it still opens by hand.`,
    `Kapaku te zyra e pompave tani ka bravë me kod, sepse njerëzit e përdornin shkallën si rrugë të shkurtër.\n\nKodi: ${shaftCode}\n\nVetëm për mirëmbajtje. Nga brenda hapet ende me dorë.`,
  ),
});

const STORIES: Template[] = [
  ({ shift }) => ({
    title: text('Night shift, week 41', 'Turni i natës, java 41'),
    body: text(
      `Mon  ${shift.staff[0]!.name}, ${shift.staff[1]!.name}\nTue  ${shift.staff[0]!.name}, ${shift.staff[2]!.name}\nWed  ${shift.staff[1]!.name}, ${shift.staff[2]!.name}\nThu  ${shift.staff[0]!.name}, ${shift.staff[1]!.name}\nFri  nobody signed up`,
      `Hën  ${shift.staff[0]!.name}, ${shift.staff[1]!.name}\nMar  ${shift.staff[0]!.name}, ${shift.staff[2]!.name}\nMër  ${shift.staff[1]!.name}, ${shift.staff[2]!.name}\nEnj  ${shift.staff[0]!.name}, ${shift.staff[1]!.name}\nPre  askush nuk u regjistrua`,
    ),
  }),
  ({ shift }) => ({
    title: text('Cough in the canteen', 'Kollë në mensë'),
    body: text(
      `From: ${shift.staff[1]!.name}\n\nHalf the lab table was coughing at lunch. They laughed about it. One of them had black fingernails.\n\nI ate outside.`,
      `Nga: ${shift.staff[1]!.name}\n\nGjysma e tavolinës së laboratorit kollitej në drekë. Qeshnin me këtë. Njëri prej tyre i kishte thonjtë e zinj.\n\nUnë hëngra jashtë.`,
    ),
  }),
  () => ({
    title: text('Notice: lift tests', 'Njoftim: provat e ashensorit'),
    body: text(
      `The evacuation lift takes its power from the main generator. It also waits for the pumps and for the relays upstairs. If one of the three is missing, the door stays shut.\n\nThis is not a fault. Please stop reporting it.`,
      `Ashensori i evakuimit merr energji nga gjeneratori kryesor. Ai pret edhe pompat dhe reletë lart. Nëse mungon njëra nga të tria, dera mbetet e mbyllur.\n\nKy nuk është defekt. Ju lutemi mos e raportoni më.`,
    ),
  }),
  ({ shift }) => ({
    title: text('To my sister (draft)', 'Motrës sime (draft)'),
    body: text(
      `They took the phones this morning. "Only until the inspection is over." There is no inspection.\n\nIf you get this, don't come to the gate. I will find a way out with ${shift.staff[2]!.name}.`,
      `Sot në mëngjes na morën telefonat. "Vetëm derisa të mbarojë kontrolli." Nuk ka asnjë kontroll.\n\nNëse e merr këtë, mos eja te porta. Do të gjej një rrugëdalje bashkë me ${shift.staff[2]!.name}.`,
    ),
  }),
  () => ({
    title: text('Radio rules', 'Rregullat e radios'),
    body: text(
      `1. One at a time.\n2. Say what you see, not what you think.\n3. Half a minute of talking and the battery is empty.\n4. If nobody answers, stop calling. Something else may be listening.`,
      `1. Vetëm një nga një.\n2. Thuaj çfarë sheh, jo çfarë mendon.\n3. Gjysmë minute bisedë dhe bateria mbaron.\n4. Nëse askush nuk përgjigjet, mos thirr më. Mund të dëgjojë dikush tjetër.`,
    ),
  }),
  ({ shift }) => ({
    title: text('Who took my sandwich', 'Kush ma mori sanduiçin'),
    body: text(
      `From: ${shift.staff[0]!.name}\n\nThird time this week. My name was on it.\n\nPS: The fridge door was torn off. Not opened. Torn off.`,
      `Nga: ${shift.staff[0]!.name}\n\nHera e tretë këtë javë. E kishte emrin tim.\n\nPS: Dera e frigoriferit ishte shkulur. Jo hapur. Shkulur.`,
    ),
  }),
  () => ({
    title: text('Delivery for the labs', 'Dërgesë për laboratorët'),
    body: text(
      `Four crates, cold, no sender. The driver kept his gloves on and didn't want a signature.\n\nCrate 3 was warm.`,
      `Katër arka, të ftohta, pa dërgues. Shoferi nuk i hoqi dorezat dhe nuk deshi nënshkrim.\n\nArka 3 ishte e ngrohtë.`,
    ),
  }),
  ({ shift }) => ({
    title: text('Water smells of metal', 'Uji bie erë metali'),
    body: text(
      `From: ${shift.staff[2]!.name}\n\nThe water behind the pumps smells of metal. The labs say it is harmless. They also say not to touch it.\n\nWhich one is it?`,
      `Nga: ${shift.staff[2]!.name}\n\nUji pas pompave bie erë metali. Laboratori thotë se është i padëmshëm. Thonë gjithashtu të mos e prekim.\n\nCila është e vërteta?`,
    ),
  }),
  () => ({
    title: text('Relay board, reminder', 'Paneli i releve, kujtesë'),
    body: text(
      `The rows on the board change every time the breaker trips. The big wall downstairs doesn't. Look at the wall, not at the last note somebody stuck on the board.\n\nTouching means side by side or one above the other.`,
      `Rreshtat në panel ndryshojnë sa herë bie siguresa. Muri i madh poshtë nuk ndryshon. Shikoni murin, jo shënimin e fundit që ngjiti dikush te paneli.\n\nPrekje do të thotë krah për krah ose njëra mbi tjetrën.`,
    ),
  }),
  ({ shift }) => ({
    title: text('Last entry', 'Shënimi i fundit'),
    body: text(
      `The alarm has been going for two hours. ${shift.staff[1]!.name} went to look and came back quiet.\n\nI'm locking the computer now. Whoever reads this: you were in the pump office, or you were lucky.`,
      `Alarmi bie prej dy orësh. ${shift.staff[1]!.name} shkoi të shihte dhe u kthye pa thënë asgjë.\n\nPo e mbyll kompjuterin tani. Kushdo që e lexon këtë: ose ke qenë në zyrën e pompave, ose ke pasur fat.`,
    ),
  }),
];

/** Seven files: the range in the recycle bin, the code of the shaft, and five of the shift. */
export function createFiles(random: Random, facts: Facts): FileText[] {
  const stories = shuffled(random, STORIES)
    .slice(0, 5)
    .map((story, i) => ({ ...story(facts), deleted: i === 0 }));
  const shown = shuffled(random, [
    { ...SHAFT(facts), deleted: false },
    ...stories,
    { ...shuffled(random, RANGE)[0]!(facts), deleted: true },
  ]);
  return shown;
}

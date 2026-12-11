import { readFile } from 'node:fs/promises';

/**
 * Sample food photos that ship with DineFlow (src/seed/menu-images; see
 * CREDITS.md there for each photo's source and licence). A restaurant can
 * pick one for an item in the back office, or fill every item that has no
 * photo with the best match by name.
 */
export interface SamplePhoto {
  file: string;
  label: string;
  /** Lower-case words an item name may contain, most specific first. */
  match: string[];
}

export const SAMPLE_PHOTOS: readonly SamplePhoto[] = [
  { file: 'chicken-kottu.jpg', label: 'Chicken kottu', match: ['chicken kottu', 'cheese kottu'] },
  { file: 'kottu.jpg', label: 'Kottu', match: ['kottu', 'koththu'] },
  { file: 'fried-rice.jpg', label: 'Fried rice', match: ['fried rice', 'nasi goreng'] },
  { file: 'rice-and-curry.jpg', label: 'Rice and curry', match: ['rice and curry', 'rice & curry', 'rice curry', 'lunch packet'] },
  { file: 'chicken-biryani.jpg', label: 'Biryani', match: ['biryani', 'buriyani'] },
  { file: 'devilled-chicken.jpg', label: 'Devilled chicken', match: ['devilled', 'deviled'] },
  { file: 'chicken-burger.jpg', label: 'Burger', match: ['burger'] },
  { file: 'spring-rolls.jpg', label: 'Spring rolls', match: ['spring roll', 'roll'] },
  { file: 'vegetable-samosa.jpg', label: 'Samosa', match: ['samosa'] },
  { file: 'french-fries.jpg', label: 'Fries', match: ['fries', 'chips'] },
  { file: 'caramel-pudding.jpg', label: 'Caramel pudding', match: ['pudding', 'caramel'] },
  { file: 'ice-cream.jpg', label: 'Ice cream', match: ['ice cream', 'sundae'] },
  { file: 'chocolate-cake.jpg', label: 'Cake', match: ['cake', 'brownie'] },
  { file: 'iced-coffee.jpg', label: 'Coffee', match: ['coffee', 'latte', 'cappuccino'] },
  { file: 'mango-smoothie.jpg', label: 'Smoothie / juice', match: ['smoothie', 'juice', 'milkshake', 'shake', 'lassi'] },
  { file: 'ceylon-tea.jpg', label: 'Tea', match: ['tea'] },
];

export const sampleByFile = (file: string): SamplePhoto | undefined => SAMPLE_PHOTOS.find((p) => p.file === file);

/**
 * The sample photo whose words fit an item name best: the longest matching
 * word wins, so "Chicken Kottu" gets the chicken kottu photo, not plain kottu.
 * Words must match whole words ("tea" matches "Ceylon Tea", not "Steak").
 */
export function bestSampleFor(name: string): SamplePhoto | null {
  const text = ` ${name.toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim()} `;
  let best: { photo: SamplePhoto; length: number } | null = null;
  for (const photo of SAMPLE_PHOTOS) {
    for (const word of photo.match) {
      if (text.includes(` ${word} `) || text.includes(` ${word}s `)) {
        if (!best || word.length > best.length) best = { photo, length: word.length };
      }
    }
  }
  return best?.photo ?? null;
}

/** The photo's bytes. The files sit in seed/menu-images, next to this folder in src and in dist. */
export function readSamplePhoto(file: string): Promise<Buffer> {
  if (!sampleByFile(file)) throw new Error(`Unknown sample photo ${file}`);
  return readFile(new URL(`../../seed/menu-images/${file}`, import.meta.url));
}

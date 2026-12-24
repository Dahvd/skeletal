// Family-tree data for the optional closeness hints. Deliberately coarse: a wrong guess can
// tell you the specimen's class (mammal, bird…) and its broad group (carnivores, rodents…),
// never its family. Telling a cat from a dog from a seal is left to the bones.
//
// Groups are real orders where that reads naturally, and a few well-known wider groups
// where orders would be obscure (marsupials, ratites, fish).

const CLASSES = {
  mammal: 'a mammal',
  bird: 'a bird',
  reptile: 'a reptile',
  amphibian: 'an amphibian',
  fish: 'a fish',
};

// key: [class, "a …" phrase, members]
const GROUPS = {
  carnivore: ['mammal', 'a carnivore', 'Badger, Bear, Bobcat, Cat, Cheetah, Cougar, Coyote, Dingo, Dog, Ferret, Fox, Hyena, Jackal, Jaguar, Leopard, Lion, Lynx, Meerkat, Mink, Mongoose, Otter, Panda, Polar bear, Raccoon, Red panda, Sea lion, Seal, Skunk, Snow leopard, Stoat, Tiger, Walrus, Weasel, Wolf, Wolverine'],
  evenhoof: ['mammal', 'an even-toed hoofed mammal', 'Alpaca, Antelope, Bison, Boar, Camel, Cow, Deer, Elk, Gazelle, Giraffe, Goat, Hippopotamus, Ibex, Impala, Llama, Moose, Mountain goat, Musk ox, Okapi, Pig, Pronghorn, Reindeer, Sheep, Warthog, Water buffalo, Wildebeest, Yak'],
  oddhoof: ['mammal', 'an odd-toed hoofed mammal', 'Donkey, Horse, Rhinoceros, Tapir, Zebra'],
  cetacean: ['mammal', 'a whale or dolphin', 'Beluga, Dolphin, Narwhal, Orca, Porpoise, Whale'],
  primate: ['mammal', 'a primate', 'Baboon, Bonobo, Chimpanzee, Gibbon, Gorilla, Human, Lemur, Monkey, Orangutan'],
  rodent: ['mammal', 'a rodent', 'Beaver, Capybara, Chipmunk, Gerbil, Groundhog, Guinea pig, Hamster, Mouse, Porcupine, Prairie dog, Rat, Squirrel, Vole'],
  lagomorph: ['mammal', 'a rabbit, hare or pika', 'Hare, Pika, Rabbit'],
  bat: ['mammal', 'a bat', 'Bat'],
  insectivore: ['mammal', 'a hedgehog, mole or shrew', 'Hedgehog, Mole, Shrew'],
  marsupial: ['mammal', 'a marsupial', 'Kangaroo, Koala, Opossum, Tasmanian devil, Wallaby, Wombat'],
  monotreme: ['mammal', 'an egg-laying mammal', 'Echidna, Platypus'],
  sirenian: ['mammal', 'a sea cow', 'Dugong, Manatee'],
  elephant: ['mammal', 'an elephant', 'Elephant'],
  xenarthran: ['mammal', 'an anteater, sloth or armadillo', 'Anteater, Armadillo, Sloth'],
  aardvark: ['mammal', 'an aardvark', 'Aardvark'],
  hyrax: ['mammal', 'a hyrax', 'Hyrax'],
  pangolin: ['mammal', 'a pangolin', 'Pangolin'],

  raptor: ['bird', 'a hawk, eagle or vulture', 'Condor, Eagle, Hawk, Osprey, Secretary bird, Vulture'],
  falcon: ['bird', 'a falcon', 'Falcon'],
  owl: ['bird', 'an owl', 'Owl'],
  ratite: ['bird', 'a big flightless bird', 'Cassowary, Emu, Kiwi, Ostrich, Rhea'],
  penguin: ['bird', 'a penguin', 'Penguin'],
  waterfowl: ['bird', 'a duck, goose or swan', 'Duck, Goose, Swan'],
  gamebird: ['bird', 'a gamebird', 'Chicken, Grouse, Peacock, Pheasant, Quail, Turkey'],
  parrot: ['bird', 'a parrot', 'Budgie, Cockatoo, Macaw, Parrot'],
  songbird: ['bird', 'a perching bird', 'Blackbird, Blue jay, Canary, Cardinal, Crow, Finch, Magpie, Raven, Robin, Sparrow, Starling, Swallow, Wren'],
  pigeon: ['bird', 'a pigeon or dove', 'Dove, Pigeon'],
  shorebird: ['bird', 'a shorebird', 'Avocet, Gull, Puffin, Sandpiper, Tern'],
  pelican: ['bird', 'a pelican, heron or ibis', 'Egret, Heron, Ibis, Pelican, Shoebill, Spoonbill'],
  seabird: ['bird', 'a cormorant, gannet or booby', 'Booby, Cormorant, Frigatebird, Gannet'],
  stork: ['bird', 'a stork', 'Stork'],
  crane: ['bird', 'a crane', 'Crane'],
  flamingo: ['bird', 'a flamingo', 'Flamingo'],
  albatross: ['bird', 'an albatross', 'Albatross'],
  loon: ['bird', 'a loon', 'Loon'],
  cuckoo: ['bird', 'a cuckoo', 'Cuckoo, Roadrunner'],
  swift: ['bird', 'a swift or hummingbird', 'Hummingbird, Swift'],
  kingfisher: ['bird', 'a kingfisher', 'Kingfisher, Kookaburra'],
  woodpecker: ['bird', 'a woodpecker or toucan', 'Toucan, Woodpecker'],

  turtle: ['reptile', 'a turtle or tortoise', 'Tortoise, Turtle'],
  crocodilian: ['reptile', 'a crocodilian', 'Alligator, Caiman, Crocodile, Gharial'],
  squamate: ['reptile', 'a lizard or snake', 'Anaconda, Bearded dragon, Boa, Chameleon, Cobra, Gecko, Gila monster, Iguana, Komodo dragon, Lizard, Monitor lizard, Python, Rattlesnake, Snake'],
  tuatara: ['reptile', 'a tuatara', 'Tuatara'],

  anuran: ['amphibian', 'a frog or toad', 'Frog, Toad'],
  salamander: ['amphibian', 'a salamander or newt', 'Axolotl, Newt, Salamander'],
  caecilian: ['amphibian', 'a caecilian', 'Caecilian'],

  rayfin: ['fish', 'a ray-finned fish', 'Anglerfish, Barracuda, Bass, Carp, Catfish, Clownfish, Cod, Eel, Flounder, Goldfish, Grouper, Halibut, Herring, Mackerel, Marlin, Perch, Pike, Piranha, Pufferfish, Salmon, Sardine, Seahorse, Sturgeon, Sunfish, Swordfish, Trout, Tuna'],
  shark: ['fish', 'a shark or ray', 'Ray, Shark'],
  lobefin: ['fish', 'a lobe-finned fish', 'Coelacanth, Lungfish'],
  jawless: ['fish', 'a jawless fish', 'Lamprey'],
};

const BY_NAME = new Map();
for (const [key, [cls, , members]] of Object.entries(GROUPS)) {
  for (const name of members.split(', ')) BY_NAME.set(name, { cls, group: key });
}

export function taxonOf(name) {
  return BY_NAME.get(name) || null;
}

/**
 * How close a wrong guess is to the answer.
 *   level 0: different class, 1: same class, 2: same broad group
 * Returns null when either animal is missing from the table (no hint is better than a wrong one).
 */
export function closeness(guess, answer) {
  const g = taxonOf(guess);
  const a = taxonOf(answer);
  if (!g || !a) return null;
  const level = g.cls !== a.cls ? 0 : g.group !== a.group ? 1 : 2;
  const cls = CLASSES[a.cls];
  const group = GROUPS[g.group][1];
  const text = [
    `Wrong branch: it isn't ${CLASSES[g.cls]}.`,
    `Warmer: it's also ${cls}, but not ${group}.`,
    `Close: it's also ${GROUPS[a.group][1]}. Now look hard at the bones.`,
  ][level];
  return { level, text };
}

export const ALL_TAXON_NAMES = [...BY_NAME.keys()];

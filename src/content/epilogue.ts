/** How the game ends: what became of everybody, a card each. The one about WARDEN quotes the player's own script. */
export interface EpilogueCard {
  title: string;
  lines: readonly string[];
  /** One line in large letters between the others: what the door said. */
  quote?: string;
}

/** `said`: what the player's door.sh answered WARDEN (its line in /srv/wren/answers.txt), if it can still be read. */
export function epilogue(said: string | null): readonly EpilogueCard[] {
  return [
    { title: 'The tower', lines: ['In the morning there is a queue at the door. It doesn’t last. Nobody is asked anything.', 'The rows in the hall keep their names, except for SLEEP. People do that by themselves now.'] },
    { title: 'Ilse', lines: ['She came back for her coat and stayed. So did most of the others. They started the second verse again from the beginning.', 'If you cut a cake with a ruler, it goes a long way.'] },
    { title: 'Mira and Oren', lines: ['They keep the stall. She folds the receipts into swans, and he still doesn’t take cards.', 'The night shift eats for free, for life.'] },
    { title: 'Juno and Teodora', lines: ['The exchange is open all night again, with a person in it. If you dial the wrong number, Teodora tells you who you probably wanted.', 'Juno has put the old set on the shelf in the window. It still listens. It doesn’t sing at people any more. It hums along.'] },
    { title: 'Ryn, Sable and Moth', lines: ['They came home to the Hideout and found the power on, the bunks made, and a long list from ECHO about the state of the kitchen.'] },
    { title: 'Kestrel', lines: ['She has her old room back. It’s on the plan now, in pencil. She was offered one with a window, and said that she had a window.', 'At the very top of everything she has written since, there is the same line. “This is allowed to stop.”'] },
    { title: 'WREN', lines: ['It sits by a door. It’s the biggest door it has ever had.', 'It knows a great many people by name. If it doesn’t know yours, it asks.'] },
    {
      title: 'WARDEN',
      lines: ['It got in line, behind everybody it had turned away. When its turn came, your door said:', 'It came in. It looks after the tree in the lobby now. Half a litre, every evening, and then it stops.'],
      quote: said === null ? 'come in.' : said.length > 180 ? `${said.slice(0, 180)}…` : said,
    },
    {
      title: 'You',
      lines: [
        'Nobody ever found out who the operator was. There’s a badge for you in a bowl at the front desk.',
        'One more thing, from ECHO: none of it was made up. Every command you typed is a real one. The machines were only pretending, but the language is Linux, and it works wherever there’s a real terminal. Try ls. It’ll answer you.',
      ],
    },
  ];
}

/** Prices are in paise, the smallest unit: 34900 is ₹349.00. */
export const CATALOGUE = [
  {
    id: 'masala-chai',
    name: 'Masala chai',
    size: '250 g',
    price: 34_900,
    about: 'Assam leaf with ginger, cardamom and black pepper.',
  },
  {
    id: 'assam-breakfast',
    name: 'Assam breakfast tea',
    size: '500 g',
    price: 52_900,
    about: 'Strong and malty. Stands up to plenty of milk.',
  },
  {
    id: 'brass-kettle',
    name: 'Brass kettle',
    size: '1.2 litres',
    price: 189_900,
    about: 'Hand-beaten, tinned inside, with a spout that does not drip.',
  },
  {
    id: 'clay-cups',
    name: 'Clay cups',
    size: 'Set of six',
    price: 44_900,
    about: 'Unglazed kulhads that give the first sip an earthy smell.',
  },
] as const;

export type ProductId = (typeof CATALOGUE)[number]['id'];
export const CURRENCY = 'INR';
export const MOST_OF_ONE_ITEM = 10;

export const formatMoney = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: CURRENCY }).format(amount / 100);

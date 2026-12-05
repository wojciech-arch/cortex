type PluralSuffix = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
type Leaf<K extends string> = K extends `${infer B}_${PluralSuffix}` ? B | K : K;

export type Paths<T> = T extends string
  ? never
  : { [K in keyof T & string]: T[K] extends string ? Leaf<K> : `${K}.${Paths<T[K]>}` }[keyof T & string];

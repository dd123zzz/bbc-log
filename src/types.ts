export type Cents = number;
export type Grams = number;
export type DateKey = string;
export type MonthKey = string;

export interface Person {
  id: string;
  name: string;
  initials: string;
  email?: string;
}

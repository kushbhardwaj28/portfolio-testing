import raw from './portfolio.json';
import type { Portfolio } from './types';

/** All site copy lives in portfolio.json; edit that file to update the content. */
export const portfolio: Portfolio = raw as Portfolio;

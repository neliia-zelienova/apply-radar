import { createContext, useContext } from "react";

/** Opens CSV import and export (set while there are applications to work with). */
export interface CsvContextType {
  importCsv: () => void;
  exportCsv: () => void;
}

export const CsvContext = createContext<CsvContextType | null>(null);

export const useCsvContext = () => useContext(CsvContext);

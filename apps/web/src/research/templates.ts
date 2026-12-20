import type { ResearchProject } from "./project";

export interface Template {
  id: string;
  title: string;
  question: string;
  /** Variables that must be in the catalogue for the template to open. */
  requires: string[];
  /** Set when no verified data exists: the template is listed but cannot be started. */
  unavailable?: string;
  project: Partial<ResearchProject>;
}

const G = (c: string) => `adm0:ne:${c}`;

/** Starting points. They set questions, data and methods; results and conclusions are left to the researcher. */
export const TEMPLATES: Template[] = [
  {
    id: "development-emissions",
    title: "Development and emissions",
    question: "What is the relationship between economic development and per-capita carbon emissions?",
    requires: ["wdi.ny.gdp.pcap.pp.kd", "wdi.en.ghg.co2.pc.ce.ar5"],
    project: {
      method: "association", x: "wdi.ny.gdp.pcap.pp.kd", y: "wdi.en.ghg.co2.pc.ce.ar5", logX: true, logY: true, themes: ["climate-change", "carbon-cycle", "development-inequality"],
      hypothesis: "Countries with a higher GDP per capita have higher CO2 emissions per capita.",
      methodology: "Cross-section of countries in one common observation year. GDP per capita at purchasing power parity (constant 2021 international $) against territorial CO2 emissions per capita (EDGAR, excluding land use). Both variables are strongly skewed, so both are log-transformed. Pearson's r and least squares on the logged values; Spearman's rank correlation as a check that does not depend on the transformation.",
    },
  },
  {
    id: "economic-power",
    title: "Global economic power",
    question: "How has the distribution of global economic power changed since 1990?",
    requires: ["wdi.ny.gdp.mktp.cd", "wdi.ny.gdp.mktp.kd", "wdi.sp.pop.totl"],
    project: {
      method: "change", x: "wdi.ny.gdp.mktp.cd", from: 1990, to: 2024, countries: [G("USA"), G("CHN"), G("JPN"), G("DEU"), G("IND"), G("GBR")], themes: ["superpowers", "economic-history"],
      hypothesis: "China's share of world GDP has risen since 1990 while the shares of the United States, Japan and the European economies have fallen.",
      methodology: "GDP, population and shares of the observed world total for six selected countries. The share's denominator is the sum of the countries that have an observation in that year, so it changes slightly over time. Current US$ shares mix real growth, inflation and exchange-rate movements; repeat the analysis with real GDP (constant 2015 US$) to separate them.",
    },
  },
  {
    id: "globalisation-development",
    title: "Globalisation and development",
    question: "Is greater trade openness associated with higher levels of economic development?",
    requires: ["wdi.ne.trd.gnfs.zs", "wdi.ny.gdp.pcap.pp.kd"],
    project: {
      method: "association", x: "wdi.ne.trd.gnfs.zs", y: "wdi.ny.gdp.pcap.pp.kd", logX: true, logY: true, themes: ["globalisation", "international-trade", "development-inequality"],
      hypothesis: "Countries whose trade is larger relative to GDP have a higher GDP per capita.",
      methodology: "Cross-section of countries in one common observation year. Trade openness (exports plus imports, % of GDP) against GDP per capita at purchasing power parity, both logged. Small economies and re-export hubs trade more relative to GDP whatever their income, so country size is a likely confounder.",
    },
  },
  {
    id: "uk-regions",
    title: "Regional inequality in the United Kingdom",
    question: "How do economic outcomes vary geographically within the United Kingdom?",
    requires: [],
    unavailable: "Needs ONS regional accounts and UK regional boundaries. Neither is in the catalogue yet, so this investigation cannot be started.",
    project: {},
  },
];

// `question_link` is kept for backward compatibility with legacy records.
export type EvidenceType = "note" | "url" | "question" | "question_link";

export interface Assessment {
  id: string;
  questionId: string;
  author: string;
  probability: number;
  createdAt: number;
}

export interface QuestionSummary {
  id: string;
  title: string;
  description: string;
  createdAt: number;
  latestAssessment: Assessment | null;
}

export interface QuestionLink {
  id: string;
  sourceQuestionId: string;
  targetQuestionId: string;
  createdAt: number;
}

export interface EvidenceItem {
  id: string;
  questionId: string;
  type: EvidenceType;
  content: string;
  sourceQuestionId: string | null;
  createdAt: number;
  sourceQuestionTitle?: string;
  sourceQuestionLatestAssessment?: Assessment | null;
}

export interface QuestionDetail extends QuestionSummary {
  assessments: Assessment[];
  evidence: EvidenceItem[];
}

export interface QuestionsResponse {
  questions: QuestionSummary[];
  links: QuestionLink[];
}

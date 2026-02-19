import { create } from "zustand";
import { persist } from "zustand/middleware";

interface UiState {
  selectedQuestionId: string | null;
  isNewQuestionPaneOpen: boolean;
  preferredAuthor: string;
  setSelectedQuestionId: (id: string | null) => void;
  setNewQuestionPaneOpen: (open: boolean) => void;
  setPreferredAuthor: (author: string) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      selectedQuestionId: null,
      isNewQuestionPaneOpen: false,
      preferredAuthor: "",
      setSelectedQuestionId: (id) =>
        set({
          selectedQuestionId: id,
          isNewQuestionPaneOpen: false
        }),
      setNewQuestionPaneOpen: (open) =>
        set((state) => ({
          isNewQuestionPaneOpen: open,
          selectedQuestionId: open ? null : state.selectedQuestionId
        })),
      setPreferredAuthor: (author) => set({ preferredAuthor: author })
    }),
    {
      name: "alethiometer-ui"
    }
  )
);

export type ExerciseCategory = 'sight-reading' | 'rhythm' | 'ear-training';

export interface ExerciseMeta {
  id: string;
  category: ExerciseCategory;
  badge: string;
  title: string;
  subtitle: string;
  theoryCardId?: string;
}

export class ExerciseRegistry {
  private readonly items = new Map<string, ExerciseMeta>();

  register(meta: ExerciseMeta): void {
    this.items.set(meta.id, meta);
  }

  registerAll(list: readonly ExerciseMeta[]): void {
    for (const item of list) {
      this.register(item);
    }
  }

  get(id: string): ExerciseMeta | undefined {
    return this.items.get(id);
  }

  listByCategory(category: ExerciseCategory): ExerciseMeta[] {
    return Array.from(this.items.values()).filter((item) => item.category === category);
  }

  listAll(): ExerciseMeta[] {
    return Array.from(this.items.values());
  }
}

export const exerciseRegistry = new ExerciseRegistry();

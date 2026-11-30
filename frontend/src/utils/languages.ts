import type { components } from '../api/generated/oj-core'

export type LanguageCode = components['schemas']['JudgeLanguageCode']

export const languages = {
  java: {
    label: 'Java',
    file: 'Main.java',
    syntax: 'java',
    template: 'public class Main {\n    public static void main(String[] args) {\n    }\n}\n',
  },
  python: {
    label: 'Python',
    file: 'main.py',
    syntax: 'python',
    template: 'def main():\n    pass\n\n\nif __name__ == "__main__":\n    main()\n',
  },
  c: {
    label: 'C',
    file: 'main.c',
    syntax: 'c',
    template: '#include <stdio.h>\n\nint main(void) {\n    return 0;\n}\n',
  },
  cpp: {
    label: 'C++',
    file: 'main.cpp',
    syntax: 'cpp',
    template: '#include <iostream>\n\nint main() {\n    return 0;\n}\n',
  },
  go: {
    label: 'Go',
    file: 'main.go',
    syntax: 'go',
    template: 'package main\n\nfunc main() {\n}\n',
  },
} satisfies Record<LanguageCode, { label: string; file: string; syntax: string; template: string }>

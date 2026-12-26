// Tool schemas offered to the model, plus tool classification sets.

export const BASE_TOOLS = [
  {
    type: 'function' as const,
    function: {
      name: 'read_file',
      description: 'Read the contents of a file. You can optionally specify a line range.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'The relative or absolute path of the file to read.'
          },
          startLine: {
            type: 'number',
            description: 'The 1-indexed start line to read (inclusive).'
          },
          endLine: { type: 'number', description: 'The 1-indexed end line to read (inclusive).' }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'write_file',
      description:
        'Create a new file or overwrite an existing file with new content. For small changes to existing files, prefer edit_file instead.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'The relative or absolute path of the file to write.'
          },
          content: { type: 'string', description: 'The full content to write to the file.' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'edit_file',
      description:
        'Make a targeted edit to an existing file by replacing a specific string. The old_string must match exactly one location in the file. Always read the file first to get the exact text.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'The relative or absolute path of the file to edit.'
          },
          old_string: {
            type: 'string',
            description:
              'The exact text to find and replace. Must be unique in the file — include surrounding context if needed.'
          },
          new_string: { type: 'string', description: 'The replacement text.' }
        },
        required: ['path', 'old_string', 'new_string']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'list_dir',
      description: 'List all files and subdirectories inside a directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'The directory path to list (e.g., ".").' }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'run_command',
      description:
        "Execute a shell command on the user's local system and get the output. Commands time out after 30 seconds.",
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The shell command to run.' }
        },
        required: ['command']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'grep_search',
      description: 'Search for text matches (case-insensitive regex) within files in a directory.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'The search term or regex pattern.' },
          path: { type: 'string', description: 'The directory path to search inside (e.g., ".").' }
        },
        required: ['pattern', 'path']
      }
    }
  }
];

export const DESTRUCTIVE_TOOLS = new Set(['write_file', 'edit_file', 'run_command']);
export const READ_ONLY_TOOLS = new Set(['read_file', 'list_dir', 'grep_search']);

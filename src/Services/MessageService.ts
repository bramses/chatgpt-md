import { Editor } from "obsidian";
import { Message } from "src/Models/Message";
import { ChatGPT_MDSettings } from "src/Models/Config";
import { FileService } from "./FileService";
import { NotificationService } from "./NotificationService";
import { HORIZONTAL_LINE_MD, NEWLINE, ROLE_ASSISTANT, ROLE_IDENTIFIER, ROLE_USER } from "src/Constants";
import { Logger } from "src/Utilities/Logger";
import {
  escapeRegExp,
  extractRoleAndMessage as extractRoleAndMessageUtil,
  getHeaderRole,
  getHeadingPrefix,
} from "../Utilities/TextHelpers";
import {
  findLinksInMessage,
  removeCommentBlocks,
  removeYAMLFrontMatter,
  splitMessages,
} from "../Utilities/MessageHelpers";

import type { ChatTarget } from "./ChatTarget";
import type { AiResponse } from "src/Types/AiTypes";

export class MessageService {
  constructor(
    private fileService: FileService,
    private notificationService: NotificationService
  ) {}

  /**
   * Clean messages from the editor content
   */
  cleanMessagesFromNote(editor: Editor): string[] {
    const messages = splitMessages(removeYAMLFrontMatter(editor.getValue()));
    return messages.map(removeCommentBlocks);
  }

  /**
   * Get messages from the editor
   */
  async getMessagesFromEditor(
    editor: Editor,
    settings: ChatGPT_MDSettings
  ): Promise<{
    messages: string[];
    messagesWithRole: Message[];
  }> {
    let messages = this.cleanMessagesFromNote(editor);

    messages = await Promise.all(
      messages.map(async (message) => {
        const links = findLinksInMessage(message);
        for (const link of links) {
          try {
            let content = await this.fileService.getLinkedNoteContent(link.title);

            if (content) {
              // remove the assistant and user delimiters
              // if the inlined note was already a chat
              const regex = new RegExp(
                `${NEWLINE}${HORIZONTAL_LINE_MD}${NEWLINE}#+ ${ROLE_IDENTIFIER}(?:${ROLE_USER}|${ROLE_ASSISTANT}).*$`,
                "gm"
              );
              content = content?.replace(regex, "");
              content = removeYAMLFrontMatter(content) || null;

              message = message.replace(
                new RegExp(escapeRegExp(link.link), "g"),
                `${NEWLINE}${link.title}${NEWLINE}${content}${NEWLINE}`
              );
            } else {
              Logger.warn(`Error fetching linked note content for: ${link.link}`);
            }
          } catch (error) {
            Logger.error("Error expanding linked note", { error, link: link.title });
          }
        }

        return message;
      })
    );

    // Extract roles from each message
    const messagesWithRole = messages.map(extractRoleAndMessageUtil);

    return { messages, messagesWithRole };
  }

  /** Complete the reply on the same destination as any streamed chunks. */
  async processResponse(target: ChatTarget, response: AiResponse, settings: ChatGPT_MDSettings): Promise<void> {
    if (response.wasAborted) return;
    const prefix = getHeadingPrefix(settings.headingLevel);
    const userHeader = getHeaderRole(prefix, ROLE_USER);
    const content =
      response.mode === "streaming"
        ? userHeader
        : getHeaderRole(prefix, ROLE_ASSISTANT, response.model) + (response.fullString || "[No response]") + userHeader;

    target.write(content, (editor, text) => {
      const cursor = editor.getCursor();
      editor.replaceRange(text, cursor);
      editor.setCursor(editor.offsetToPos(editor.posToOffset(cursor) + text.length));
    });
    await target.finishWrites();
  }
}

// What a site shows once Submit went through. Not "is submitted": postings say "once your application is submitted".
const SENT = /thank(s| you) for (applying|your application|submitting)|application (has been |was )?(successfully )?(submitted|received)|received your application/i;

/** The page's visible text reads as an application's confirmation. */
export const confirmsSubmit = (text: string) => SENT.test(text);

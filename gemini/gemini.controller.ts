/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Inject,
  Post,
} from '@nestjs/common';
import { GeminiService } from './gemini.service.ts';

@Controller()
export class GeminiController {
  constructor(@Inject(GeminiService) private readonly geminiService: GeminiService) {}

  @Get('health')
  health() {
    return this.geminiService.getHealth();
  }

  @Post('gemini/tts')
  async tts(@Body() body: Record<string, any>) {
    try {
      return await this.geminiService.synthesizeUzbekTts(body);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      console.error('Gemini Uzbek TTS error:', error);
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(String(error?.message || ''));
      throw new HttpException(
        {
          error: isQuota
            ? 'Gemini ovoz limiti vaqtincha to‘ldi. Birozdan so‘ng qayta urinib ko‘ring.'
            : 'O‘zbekcha ovoz yaratishda xatolik yuz berdi',
        },
        isQuota ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  @Post('gemini/mastery-congrats')
  async masteryCongrats(@Body() body: Record<string, any>) {
    try {
      return await this.geminiService.generateMasteryCongrats(body);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      console.error('Gemini mastery congratulation error:', error);
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(String(error?.message || ''));
      throw new HttpException(
        {
          error: isQuota
            ? 'Gemini AI so‘rovlar limiti vaqtincha to‘ldi. Birozdan so‘ng qayta urinib ko‘ring.'
            : 'AI ovozli tabrikni yaratishda xatolik yuz berdi. Qayta urinib ko‘ring.',
        },
        isQuota ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  @Post('gemini/transcribe')
  async transcribe(@Body() body: Record<string, any>) {
    try {
      return await this.geminiService.transcribeAudio(body);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      console.error('Audio transcription error:', error);
      throw new HttpException(
        { error: error?.message || 'Transkripsiya qilishda xatolik yuz berdi' },
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  @Post('gemini/evaluate-pronunciation')
  async evaluatePronunciation(@Body() body: Record<string, any>) {
    try {
      return await this.geminiService.evaluatePronunciation(body);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      console.error('Pronunciation evaluation error:', error);
      throw new HttpException(
        { error: error?.message || 'Talaffuzni AI orqali tahlil qilishda xatolik yuz berdi' },
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  @Post('gemini/chat')
  async chat(@Body() body: Record<string, any>) {
    try {
      return await this.geminiService.chat(body);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      console.error('Gemini chat error:', error);
      throw new HttpException(
        { error: error?.message || 'Chat serverida xatolik yuz berdi' },
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }
}

import { Body, Controller, Get, Header, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiOperation, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import { LocalFilePathRequestDto } from './dtos/local-file-path-request.dto';
import { LocalFilesApiService } from './local-files-api.service';

/**
 * Local paths the agent touched: a preview for images, and a reveal in the machine's file manager.
 */
@ApiTags('local-files')
@Controller('local-files')
export class LocalFilesController {
  constructor(private readonly localFiles: LocalFilesApiService) {}

  @Get('preview')
  @ApiOperation({ summary: 'Stream a local image file for the inspector preview' })
  @ApiQuery({ name: 'path', description: 'Absolute path of an image on the agent machine' })
  @ApiProduces('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'image/bmp')
  @ApiOkResponse({ description: 'The image bytes' })
  @Header('Cache-Control', 'private, max-age=60')
  preview(@Query('path') path: string): StreamableFile {
    const { stream, mediaType } = this.localFiles.preview(path ?? '');
    return new StreamableFile(stream, { type: mediaType });
  }

  @Post('reveal')
  @ApiOperation({ summary: 'Reveal a local file in the machine file manager and select it' })
  @ApiBody({ type: LocalFilePathRequestDto })
  @ApiOkResponse({ schema: { properties: { ok: { type: 'boolean', example: true } } } })
  reveal(@Body() body: LocalFilePathRequestDto): { ok: true } {
    return this.localFiles.reveal(body.path);
  }
}

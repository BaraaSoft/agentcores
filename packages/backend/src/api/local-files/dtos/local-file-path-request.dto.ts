import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

/** An absolute path on the machine that runs the agent. */
export class LocalFilePathRequestDto {
  @ApiProperty({
    example: '/Users/owner/Downloads/AgentCores Launch/og-banner.png',
    description: 'Absolute path of the file on the agent machine',
  })
  @IsString()
  @IsNotEmpty()
  path!: string;
}

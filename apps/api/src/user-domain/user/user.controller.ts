import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { UserService } from './user.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { FindUsersDto } from './dto/find-users.dto.js';
import { Public } from '../../auth/decorators/public.decorator.js';
import { SingleFileStorageInterceptor } from '../../storage/interceptors/single-file-storage.interceptor.js';
import { StorageFileType } from '../../storage/interfaces/storage-file-type.interface.js';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Public()
  @Post()
  create(@Body() createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto);
  }

  @Get()
  findAll(@Query() query?: FindUsersDto) {
    return this.userService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.userService.findOne(id);
  }

  @Patch(':id')
  @UseInterceptors(
    SingleFileStorageInterceptor(
      'profilePic',
      'profile-pics',
      StorageFileType.IMAGE,
    ),
  )
  update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
    @UploadedFile() profilePic?: Express.MulterS3.File,
  ) {
    return this.userService.update(id, updateUserDto, profilePic);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.userService.remove(id);
  }
}
